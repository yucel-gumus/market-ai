import { getStoreTheme } from '@/lib/marketUtils';
import { formatBranchName, normalizeString } from '@/lib/stringUtils';
import type { ConsolidationBranch, ConsolidationItem, ConsolidationPlan, ConsolidationSwitch, Product } from '@/types';

/** Konsolidasyon planındaki şubeleri ham anahtar yerine okunur marka adıyla birleştirir (`a101` → `A101`). */
export function formatBranchList(branches: readonly ConsolidationBranch[]): string {
  return branches
    .map(branch =>
      branch.marketAdi
        ? getStoreTheme(branch.marketAdi).label
        : (branch.depotName ? formatBranchName(branch.depotName) : branch.depotId),
    )
    .join(' + ');
}

export interface LivePlanPick {
  ingredient: string;
  productId?: string;
  title?: string;
  depotId?: string;
  unitPrice?: number;
  quantity?: number;
  quantityFor?: (product: Product) => number | undefined;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface ProjectedConsolidationPlan {
  items: ConsolidationItem[];
  switches: ConsolidationSwitch[];
  /** Plan önizlemesinde gösterilecek fiyat toplamı (çıkarılanlar düşülür). */
  displayTotal: number;
  /** Plan önizlemesinde gösterilecek fiyat farkı (çıkarılan malzemeler varsa yalnızca aktif kalemlerden hesaplanır). */
  displayDelta: number;
  hasSameProductDepotDiff: boolean;
  deltaIsEstimate: boolean;
}

/**
 * Kullanıcı bazı malzemeleri sepetten çıkardıysa plan önizlemesini ve switch listesini
 * aktif malzemelere göre daraltır (çıkarılan kalemi "değişir" diye göstermez).
 * Canlı sepet seçimi verilirse, hedef plan mevcut sepete göre hesaplanır.
 */
export function projectPlanForCart(
  plan: ConsolidationPlan,
  removedIngredients: readonly string[] = [],
  livePicks?: readonly LivePlanPick[],
): ProjectedConsolidationPlan {
  const removed = new Set(removedIngredients.map(normalizeString));
  const items = removed.size
    ? plan.items.filter(item => !removed.has(normalizeString(item.ingredient)))
    : plan.items;
  const switches = removed.size
    ? plan.switches.filter(sw => !removed.has(normalizeString(sw.ingredient)))
    : plan.switches;

  if (livePicks && livePicks.length > 0 && items.length > 0) {
    const pickMap = new Map<string, LivePlanPick>();
    for (const pick of livePicks) {
      pickMap.set(normalizeString(pick.ingredient), pick);
    }

    const matchedPicks = items.map(item => pickMap.get(normalizeString(item.ingredient)));
    const allMatchedWithPrice = matchedPicks.every(
      (pick): pick is LivePlanPick & { productId: string; unitPrice: number } =>
        Boolean(pick?.productId && typeof pick.unitPrice === 'number' && Number.isFinite(pick.unitPrice)),
    );

    if (allMatchedWithPrice) {
      let planTotal = 0;
      let currentTotal = 0;
      const liveSwitches: ConsolidationSwitch[] = [];

      items.forEach((item, index) => {
        const pick = matchedPicks[index]!;
        const sameProduct = pick.productId === item.product.id;
        const currentQty = pick.quantity && pick.quantity > 0 ? pick.quantity : 1;
        const recomputed = !sameProduct ? pick.quantityFor?.(item.product) : undefined;
        const planQty = sameProduct
          ? currentQty
          : recomputed && recomputed > 0
            ? recomputed
            : pick.quantity && pick.quantity > 0
              ? pick.quantity
              : item.quantity && item.quantity > 0
                ? item.quantity
                : 1;
        const planLineTotal = item.price * planQty;
        const currentLineTotal = pick.unitPrice! * currentQty;
        planTotal += planLineTotal;
        currentTotal += currentLineTotal;

        if (!sameProduct) {
          liveSwitches.push({
            ingredient: item.ingredient,
            fromTitle: pick.title,
            toTitle: item.product.title,
            delta: round2(planLineTotal - currentLineTotal),
          });
        }
      });

      const displayTotal = Math.max(0, round2(planTotal));
      const displayDelta = round2(displayTotal - round2(currentTotal));
      const switchDeltaSum = round2(
        liveSwitches.reduce((sum, sw) => sum + (typeof sw.delta === 'number' && Number.isFinite(sw.delta) ? sw.delta : 0), 0),
      );
      const hasSameProductDepotDiff = Math.abs(displayDelta - switchDeltaSum) >= 0.01;

      return {
        items,
        switches: liveSwitches,
        displayTotal,
        displayDelta,
        hasSameProductDepotDiff,
        deltaIsEstimate: false,
      };
    }
  }

  const switchDeltaSum = switches.reduce(
    (sum, sw) => (typeof sw.delta === 'number' && Number.isFinite(sw.delta) ? sum + sw.delta : sum),
    0,
  );
  const hasRemovedItems = removed.size > 0 && (items.length < plan.items.length || switches.length < plan.switches.length);
  const removedItemsTotal = hasRemovedItems
    ? plan.items
        .filter(item => removed.has(normalizeString(item.ingredient)))
        .reduce((sum, item) => sum + item.price * (item.quantity && item.quantity > 0 ? item.quantity : 1), 0)
    : 0;
  const displayTotal = hasRemovedItems
    ? Math.max(0, round2(plan.total - removedItemsTotal))
    : plan.total;
  const deltaIsEstimate = hasRemovedItems;
  const displayDelta = deltaIsEstimate ? switchDeltaSum : plan.delta;
  const hasSameProductDepotDiff = !deltaIsEstimate && Number.isFinite(plan.delta) && Math.abs(plan.delta - switchDeltaSum) >= 0.01;

  return {
    items,
    switches,
    displayTotal,
    displayDelta,
    hasSameProductDepotDiff,
    deltaIsEstimate,
  };
}

/** Sepetteki malzeme başına mevcut seçim (plan uygulanırken karşılaştırma için). */
export interface CurrentIngredientPick {
  ingredient: string;
  product?: Product;
  /** Mevcut ürünün adedi; yeni ürün için adet hesaplanamazsa korunur. */
  quantity?: number;
  /**
   * Plan farklı bir ürüne geçiriyorsa, o ürünün paket boyutuna göre gereken adet.
   * Hesaplanamıyorsa undefined döner ve `quantity` kullanılır (1 kg yerine 500 g'lık
   * pakete geçildiğinde adedin 1 kalıp tarifin yarım kalmaması için).
   */
  quantityFor?: (product: Product) => number | undefined;
}

export interface CartChanges {
  /** Sepetten çıkarılacak ürün kimlikleri (plan farklı ürün seçtiyse). */
  removes: string[];
  /** Sepete eklenecek ürünler; şube plandan sabitlenir. */
  adds: { product: Product; depotId: string; quantity: number }[];
  /** Ürün aynı kalıp yalnızca şube sabitlenecekse. */
  depotUpdates: { productId: string; depotId: string }[];
  /** Kullanıcıya gösterilecek ürün değişimleri. */
  switches: { ingredient: string; fromTitle?: string; toTitle?: string }[];
  /** Planın kapsadığı ürün kimlikleri (tariftten eklenenler takibi için). */
  productIds: string[];
}

/**
 * Konsolidasyon planını sepette uygulanacak değişikliklere çevirir (saf fonksiyon).
 * Kural: plan farklı bir ürün seçtiyse eski ürün çıkarılır ve yenisi sabitlenmiş şubeyle eklenir;
 * ürün aynıysa yalnızca şube sabitlenir. Adet, sepetteki mevcut değerden korunur.
 */
export function planCartChanges(plan: ConsolidationPlan, current: CurrentIngredientPick[]): CartChanges {
  const changes: CartChanges = { removes: [], adds: [], depotUpdates: [], switches: [], productIds: [] };
  for (const item of plan.items) {
    // Malzeme adı seçim yanıtındaki gibi normalize edilerek eşleştirilir (büyük/küçük harf, boşluk).
    const key = normalizeString(item.ingredient);
    const found = current.find(entry => normalizeString(entry.ingredient) === key);
    if (!found) continue;
    const sameProduct = found.product?.id === item.product.id;
    if (found.product && !sameProduct) {
      changes.removes.push(found.product.id);
      changes.switches.push({ ingredient: item.ingredient, fromTitle: found.product.title, toTitle: item.product.title });
    }
    if (sameProduct) {
      changes.depotUpdates.push({ productId: item.product.id, depotId: item.depotId });
    } else {
      const recomputed = found.quantityFor?.(item.product);
      const quantity = recomputed && recomputed > 0 ? recomputed : found.quantity && found.quantity > 0 ? found.quantity : 1;
      changes.adds.push({ product: item.product, depotId: item.depotId, quantity });
    }
    changes.productIds.push(item.product.id);
  }
  return changes;
}
