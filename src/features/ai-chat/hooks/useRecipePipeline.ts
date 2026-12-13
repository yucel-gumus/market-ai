'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { describeFailure, isServiceFailure, toErrorMessage } from '@/lib/errorUtils';
import { LlmService } from '@/services/llmService';
import { buildIngredientMatches, type IngredientMatch } from '@/lib/ingredientSelection';
import { branchForProduct } from '@/lib/branchSelection';
import { formatBranchList, planCartChanges } from '@/lib/applyConsolidation';
import { recipePackageQuantity, type IngredientRequirement } from '@/lib/recipeQuantity';
import { sessionMatchesSelection } from '@/lib/locationSession';
import { formatCurrency, normalizeString } from '@/lib/stringUtils';
import { useAppStore } from '@/store/useAppStore';
import type { ConsolidationPlan, ConsolidationPlans, Product } from '@/types';

export type PipelineStep = 'input' | 'ingredients' | 'processing' | 'complete';

/** Mesajı tek noktayla biten cümleye çevirir (ardına başka cümle eklenebilsin). */
function asSentence(text: string): string {
  const trimmed = text.trim().replace(/[.\s]+$/, '');
  return trimmed ? `${trimmed}.` : '';
}

function stampPlanCheckedAt(
  plan: ConsolidationPlan | null | undefined,
  checkedAt: string
): ConsolidationPlan | null | undefined {
  if (!plan) return plan;
  return {
    ...plan,
    items: plan.items.map(item => ({
      ...item,
      product: { ...item.product, priceCheckedAt: item.product.priceCheckedAt ?? checkedAt },
    })),
  };
}
interface Options {
  addManyToCart: (products: Product[], quantities?: Record<string, number>, depotOverrides?: Record<string, string>) => void;
  removeFromCart: (id: string) => void;
  setItemDepot: (productId: string, depotId: string) => void;
}

export function useRecipePipeline({ addManyToCart, removeFromCart, setItemDepot }: Options) {
  const [foodName, setFoodName] = useState('');
  const [servings, setServings] = useState(4);
  const [currentStep, setCurrentStep] = useState<PipelineStep>('input');
  const [ingredients, setIngredients] = useState<string[]>([]);
  const [requirements, setRequirements] = useState<IngredientRequirement[]>([]);
  const [matches, setMatches] = useState<IngredientMatch[]>([]);
  // Sunucunun konsolidasyon planları (tek/iki şube): modlar bu planla gerçekten uygulanabilir olur.
  const [plans, setPlans] = useState<ConsolidationPlans | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kullanıcının bilinçli olarak listeden/sepetten çıkardığı malzemeler: bunlar
  // "doğrulanmış ürün seçilemedi" gibi gösterilmemeli (kullanıcı kararı, hata değil).
  const [removedIngredients, setRemovedIngredients] = useState<string[]>([]);
  // Bu tarif akışında sepete eklenen ürünler: mevcut sepetle karışmasın.
  const [recipeAddedIds, setRecipeAddedIds] = useState<string[]>([]);
  const runRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => { runRef.current++; abortRef.current?.abort(); }, []);
  const recipeRequest = `${foodName.trim()} (${servings} kişilik)`;

  // Market adımında seçilen konum ve şubeler, ürünlerin doğru marketlerden gelmesi için sunucuya iletilir.
  const selectedAddress = useAppStore(state => state.selectedAddress);
  const selectedDistance = useAppStore(state => state.selectedDistance);
  const selectedMarkets = useAppStore(state => state.marketSession?.selectedMarkets);
  const marketSession = useAppStore(state => state.marketSession);
  const saveMarketSelection = useAppStore(state => state.saveMarketSelection);
  const validSession = sessionMatchesSelection(marketSession, selectedAddress, selectedDistance);
  const location = useMemo(
    () =>
      selectedAddress
        ? {
            latitude: selectedAddress.latitude,
            longitude: selectedAddress.longitude,
            distance: selectedDistance,
            // Yalnızca kullanıcının seçtiği geçerli oturum şubeleri aransın; aksi halde
            // eski/uyumsuz marketlerden ürün gelir ve fiyat/rota karşılaştırması kilitlenir.
            depots: validSession && selectedMarkets?.length ? selectedMarkets.map(m => m.id) : undefined,
          }
        : undefined,
    [selectedAddress, selectedDistance, selectedMarkets, validSession]
  );

  const resetForm = useCallback(() => {
    runRef.current++; abortRef.current?.abort();
    setFoodName(''); setCurrentStep('input'); setIngredients([]); setRequirements([]); setMatches([]); setPlans(null); setError(null); setIsLoading(false);
    setRemovedIngredients([]); setRecipeAddedIds([]);
    // Yeni tarif başlatmak mevcut alışveriş listesini silmez.
  }, []);
  const removeIngredient = useCallback((ingredient: string) => setIngredients(prev => prev.filter(i => i !== ingredient)), []);

  const handleSubmit = useCallback(async (e?: { preventDefault?: () => void }) => {
    e?.preventDefault?.();
    if (!foodName.trim() || isLoading) return;
    const run = ++runRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoading(true); setError(null); setMatches([]);
    try {
      const data = await LlmService.generateRecipeList(recipeRequest, controller.signal);
      if (run !== runRef.current) return;
      // Boş mesajlı hata = "içerik bulunamadı": catch'te yemek adı yönlendirmesi gösterilir.
      // Backend bir açıklama gönderdiyse (data.message) kullanıcıya o da iletilir.
      if (!data.success || !Array.isArray(data.ingredients)) throw new Error(typeof data.message === 'string' ? data.message.trim() : '');
      const seen = new Set<string>();
      const list = data.ingredients.filter(i => typeof i === 'string' && i.trim())
        .map(i => i.trim()).filter(i => { const key = normalizeString(i); if (seen.has(key)) return false; seen.add(key); return true; });
      if (!list.length) throw new Error('');
      const normalizedList = new Set(list.map(normalizeString));
      setIngredients(list);
      setRequirements(
        (data.ingredientDetails ?? []).filter(
          d =>
            typeof d?.name === 'string' &&
            normalizedList.has(normalizeString(d.name)) &&
            Number.isFinite(d.amount) &&
            d.amount > 0 &&
            ['g', 'ml', 'adet'].includes(d.unit)
        )
      );
      setCurrentStep('ingredients');
    } catch (err) {
      // İptal edilen/eskiyen koşunun hatası ekrana yazılmaz.
      if (run !== runRef.current) return;
      if (isServiceFailure(err)) {
        // Ağ, zaman aşımı, hız sınırı veya 5xx: sorun yemek adında değil. "Adı değiştirin"
        // demek kullanıcıyı yanlış yöne sürüklüyordu; gerçek nedeni söyle.
        setError(`Malzeme listesi şu anda alınamadı: ${asSentence(describeFailure(err, 'Servis yanıt vermedi'))} Yemek adını değiştirmeniz gerekmez; biraz bekleyip tekrar deneyin.`);
      } else {
        // Katalogda karşılığı olmayan/yanlış yazılmış yemek adı en sık hata: kullanıcıyı yönlendir.
        const detail = toErrorMessage(err, '').trim();
        const guidance = `"${foodName.trim()}" için malzeme listesi oluşturulamadı. Yemeğin bilinen adını yazmayı deneyin (örn. "mercimek çorbası", "menemen") veya adı daha genel bir ifadeyle arayın.`;
        setError(detail ? `${guidance} (Sunucu: ${detail})` : guidance);
      }
    }
    finally { if (run === runRef.current) setIsLoading(false); }
  }, [foodName, recipeRequest, isLoading]);

  const confirmIngredients = useCallback(async () => {
    if (isLoading || !ingredients.length) return;
    const run = ++runRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoading(true); setCurrentStep('processing'); setError(null);
    setRemovedIngredients([]);
    const warnings: string[] = [];
    try {
      // Malzeme onayından sonrası tamamen sunucuda: arama + seçim + doğrulama.
      // İstemci yalnızca tarif, malzeme ve konum gönderir; aday ürün göndermez.
      // Kullanıcının listeden çıkardığı malzemelerin miktar bilgisi sunucuya gönderilmez.
      const activeKeys = new Set(ingredients.map(normalizeString));
      const activeRequirements = requirements.filter(r => activeKeys.has(normalizeString(r.name)));
      const response = await LlmService.selectProducts(ingredients, recipeRequest, location, controller.signal, activeRequirements);
      if (run !== runRef.current) return;
      if (!response.success || !Array.isArray(response.selections)) {
        throw new Error((typeof response.message === 'string' && response.message.trim()) || 'Ürün seçimi alınamadı.');
      }
      // Sözleşme nöbeti: başarılı denip kimliksiz ürün dönerse sessizce devam etme.
      if (response.selections.some(s => s.success && !s.product?.id)) {
        throw new Error('AI backend ürün kimliği döndürmedi; sunucu sözleşmesi güncel değil.');
      }
      const checkedAt = new Date().toISOString();
      const resolved = buildIngredientMatches(ingredients, response.selections, checkedAt).map(match => {
        const key = normalizeString(match.ingredient);
        const requiredAmount = requirements.find(r => normalizeString(r.name) === key);
        return {
          ...match,
          requiredAmount,
          packageQuantity: match.product ? recipePackageQuantity(match.product, requiredAmount) : undefined,
        };
      });
      const stampedPlans = response.plans
        ? {
            single: stampPlanCheckedAt(response.plans.single, checkedAt),
            two: stampPlanCheckedAt(response.plans.two, checkedAt),
          }
        : null;
      setMatches(resolved);
      setPlans(stampedPlans);
      addManyToCart(
        resolved.flatMap(match => match.product ? [match.product] : []),
        Object.fromEntries(resolved.filter(m => m.product && m.packageQuantity).map(m => [m.product!.id, m.packageQuantity!]))
      );
      setRecipeAddedIds([...new Set(resolved.flatMap(match => match.product ? [match.product.id] : []))]);
      const noProduct = resolved.filter(m => !m.product);
      // Ayrım önemli: "başka şubede var" bir çıkmaz sokak değil, tek dokunuşluk seçim;
      // "hiç bulunamadı" ise gerçek katalog boşluğu.
      const elsewhere = noProduct.filter(m => m.candidates.length).map(m => m.ingredient);
      const notFound = noProduct.filter(m => !m.candidates.length).map(m => m.ingredient);
      if (elsewhere.length) {
        warnings.push(`Şu malzemeler seçtiğiniz şubelerde yok, yakınınızdaki şubelerde bulundu: ${elsewhere.join(', ')}. Aşağıdan seçebilirsiniz.`);
      }
      if (notFound.length) {
        warnings.push(`Şu malzemeler için ürün bulunamadı: ${notFound.join(', ')}. Ürün aramasından ekleyebilirsiniz.`);
      }
      if (response.message) warnings.push(response.message);
      setError(warnings.length ? [...new Set(warnings)].join(' ') : null);
      setCurrentStep('complete');
    } catch (err) {
      if (run !== runRef.current) return;
      // İstek başarısız: "Analiz Tamamlandı" ekranına geçme. Malzeme listesi korunur ve
      // kullanıcı aynı listeyle yeniden deneyebilir (tarifi baştan ürettirmek zorunda kalmaz).
      setError(`Ürün araması tamamlanamadı: ${asSentence(describeFailure(err, 'Bilinmeyen hata'))} Malzeme listeniz duruyor; "Malzemeleri Onayla & Marketleri Tara" ile tekrar deneyebilirsiniz.`);
      setMatches([]);
      setPlans(null);
      setCurrentStep('ingredients');
    } finally { if (run === runRef.current) setIsLoading(false); }
  }, [isLoading, ingredients, requirements, recipeRequest, addManyToCart, location]);

  const chooseProduct = useCallback((ingredient: string, productId: string) => {
    const match = matches.find(m => m.ingredient === ingredient);
    const product = match?.candidates.find(p => p.id === productId);
    if (!product) return;
    // Ürün seçili marketlerde satılmıyorsa (örn. yalnızca başka bir şubede varsa), o şubeyi
    // seçime ekle. Aksi halde fiyatı "seçili şubelerde geçersiz" sayılır ve kullanıcının
    // kendi seçimiyle tüm sepet karşılaştırması kilitlenir.
    const branch = marketSession
      ? branchForProduct(product, marketSession.selectedMarkets.map(m => m.id), marketSession.selectedAddress)
      : null;
    if (branch && marketSession) {
      saveMarketSelection({
        distance: marketSession.distance,
        selectedAddress: marketSession.selectedAddress,
        selectedMarkets: [...marketSession.selectedMarkets, branch],
        totalMarkets: marketSession.totalMarkets ?? marketSession.selectedMarkets.length + 1,
      });
    }
    const normalizedIngredient = normalizeString(ingredient);
    const requiredAmount = requirements.find(r => normalizeString(r.name) === normalizedIngredient);
    const packageQuantity = recipePackageQuantity(product, requiredAmount);
    addManyToCart([product], packageQuantity ? { [product.id]: packageQuantity } : undefined);
    setMatches(prev => prev.map(m => m.ingredient === ingredient ? { ...m, product, source: 'manual', requiredAmount, packageQuantity } : m));
    setRecipeAddedIds(prev => prev.includes(product.id) ? prev : [...prev, product.id]);
    setRemovedIngredients(prev => prev.filter(name => name !== ingredient));
    if (branch) {
      const label = branch.brand && branch.brand !== branch.name ? `${branch.brand} (${branch.name})` : branch.brand ?? branch.name;
      setError(`${label} şubesi seçili marketlere eklendi: "${product.title}" yalnızca orada bulundu. İstemezseniz Konum & Marketler sayfasından çıkarabilirsiniz.`);
    }
  }, [matches, requirements, addManyToCart, marketSession, saveMarketSelection]);

  const forgetProduct = useCallback((productId: string) => {
    // Kullanıcının bilinçli olarak çıkardığı ürün: sepetten gider, eşleşme listesinden düşer
    // ve "eksik/tamamlanması gereken" sayılmaz; ayrı bir "kaldırdıklarınız" listesinde görünür.
    const target = matches.find(match => match.product?.id === productId);
    if (target) setRemovedIngredients(names => names.includes(target.ingredient) ? names : [...names, target.ingredient]);
    setMatches(prev => prev.map(match => match.product?.id === productId ? { ...match, product: undefined, source: undefined, reasoning: undefined } : match));
    setRecipeAddedIds(prev => prev.filter(id => id !== productId));
  }, [matches]);
  /**
   * Sunucunun konsolidasyon planını sepete uygular: farklı ürün seçilmişse ürünü değiştirir,
   * aynı ürün başka şubedeyse şubeyi sabitler. Böylece "tek/iki mağaza" modları gerçekten çalışır
   * (seçilen depo ancak ürün o şubede satılıyorsa geçerli olur).
   */
  const applyPlan = useCallback((plan: ConsolidationPlan, liveDelta?: number) => {
    // Kullanıcının bilinçli çıkardığı malzemeler plan uygulanırken geri eklenmez.
    const active = matches.filter(match => !removedIngredients.includes(match.ingredient));
    const changes = planCartChanges(plan, active.map(match => ({
      ingredient: match.ingredient,
      product: match.product,
      quantity: match.packageQuantity ?? 1,
      // Ürün değişiyorsa adet yeni paketin gramaj/hacmine göre yeniden hesaplanır.
      quantityFor: (product: Product) => recipePackageQuantity(product, match.requiredAmount),
    })));
    for (const id of changes.removes) removeFromCart(id);
    for (const update of changes.depotUpdates) setItemDepot(update.productId, update.depotId);
    if (changes.adds.length) {
      addManyToCart(
        changes.adds.map(change => change.product),
        Object.fromEntries(changes.adds.map(change => [change.product.id, change.quantity])),
        Object.fromEntries(changes.adds.map(change => [change.product.id, change.depotId])),
      );
    }
    const planned = new Map(plan.items.map(item => [normalizeString(item.ingredient), item.product]));
    setMatches(prev => prev.map(m => {
      const product = planned.get(normalizeString(m.ingredient));
      if (!product || removedIngredients.includes(m.ingredient)) return m;
      if (m.product?.id === product.id) return { ...m, product, source: 'plan' as const };
      // Farklı ürüne geçildi: eski ürünün gerekçesi ve paket adedi artık geçerli değil.
      return {
        ...m, product, source: 'plan' as const, reasoning: undefined,
        packageQuantity: recipePackageQuantity(product, m.requiredAmount) ?? m.packageQuantity,
      };
    }));
    const applied = changes.productIds;
    setRecipeAddedIds(prev => [...new Set([...prev.filter(id => !changes.removes.includes(id)), ...applied])]);
    const switches = changes.switches.map(item => `${item.ingredient}: ${item.fromTitle ?? '—'} → ${item.toTitle ?? '—'}`);
    const label = formatBranchList(plan.branches);
    const hadPriorAdjustments = matches.some(m => m.source === 'plan' || m.source === 'manual');
    const planMatchesBaseline = !hadPriorAdjustments && removedIngredients.length === 0 && changes.adds.every(change => {
      const plannedItem = plan.items.find(item => item.product.id === change.product.id);
      return change.quantity === (plannedItem?.quantity ?? 1);
    });
    const resolvedDelta =
      typeof liveDelta === 'number' && Number.isFinite(liveDelta)
        ? liveDelta
        : planMatchesBaseline && Number.isFinite(plan.delta)
          ? plan.delta
          : undefined;
    const delta = resolvedDelta !== undefined
      ? `, sepet farkı ${resolvedDelta > 0 ? '+' : resolvedDelta < 0 ? '−' : ''}${formatCurrency(Math.abs(resolvedDelta))}`
      : ', güncel sepet toplamı aşağıda güncellendi';
    const head = applied.length
      ? `${label} planı uygulandı: ${applied.length} kalem${delta}.`
      : 'Plan uygulanacak kalem bulunamadı.';
    const detail = switches.length ? ` Değişen ürünler — ${switches.join('; ')}.` : '';
    setError(`${head}${detail}`);
  }, [matches, removedIngredients, addManyToCart, removeFromCart, setItemDepot]);

  const clearSelections = useCallback(() => {
    setMatches(prev => prev.map(match => ({ ...match, product: undefined, source: undefined, reasoning: undefined })));
    setRecipeAddedIds([]);
  }, []);

  return {
    forgetProduct, clearSelections, plans, applyPlan,
    foodName, setFoodName, servings, setServings, recipeRequest, currentStep, ingredients, setIngredients, requirements,
    matches, isLoading, error, setError, handleSubmit, confirmIngredients, removeIngredient, resetForm, chooseProduct,
    removedIngredients, recipeAddedIds,
    // Eski sonuç bileşenleri için yalnızca doğrulanmış seçimleri sun.
    results: { missingProducts: matches.filter(m => !m.product && !removedIngredients.includes(m.ingredient)).map(m => m.ingredient),
      selectedProducts: matches.flatMap(m => m.product ? [m.product] : []) },
  };
}
