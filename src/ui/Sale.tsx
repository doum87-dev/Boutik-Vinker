import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Receipt } from "./Receipt";
import { createId } from "../domain/id";
import { formatFcfa } from "../domain/money";
import { isMobileMethod } from "../domain/closing";
import { stockStatus } from "../domain/inventory";
import { popularity } from "../domain/rotation";
import { aggregateBase, assertEnoughStock, StockError } from "../domain/stock";
import { formatQty, formatQtyUnit, toBaseQuantity } from "../domain/units";
import { CREDIT_METHOD, PAYMENT_METHODS, paymentLabel, type PaymentMethod, type Product, type SaleInput, type SaleLineInput } from "../domain/types";
import { validateSale } from "../domain/validate";
import { saveSale } from "../db/repository";
import { BarcodeScanner } from "./BarcodeScanner";
import { useCustomers, useProducts, useSales } from "./hooks";
import { useCan, useManagerRights } from "./permissions";
import { usePaging } from "./Pager";
import { useSession } from "./session";

interface CartLine {
  productId: string;
  unitId: string;
  quantity: number;
}

const CART_KEY = "boutik-vinker-cart";

export function SalePage() {
  const { seller, settings } = useSession();
  const products = useProducts() ?? [];
  const customers = useCustomers() ?? [];
  const sales = useSales() ?? [];
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Tous");
  const [cart, setCart] = useState<CartLine[]>(readCart);
  const [open, setOpen] = useState(false);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  useEffect(() => {
    if (!justAdded) return;
    const timer = window.setTimeout(() => setJustAdded(null), 1800);
    return () => window.clearTimeout(timer);
  }, [justAdded]);
  const [picker, setPicker] = useState<Product | null>(null);
  const [scan, setScan] = useState(false);
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("especes");
  const [customerId, setCustomerId] = useState("");
  const [paymentRef, setPaymentRef] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ total: number; method: PaymentMethod; sale: SaleInput } | null>(null);
  const [receipt, setReceipt] = useState<SaleInput | null>(null);
  const managerRights = useManagerRights();
  const discountRight = useCan("discount");
  const canDiscount = managerRights && discountRight;
  const [discountText, setDiscountText] = useState("");
  const [discountReason, setDiscountReason] = useState("");

  useEffect(() => {
    sessionStorage.setItem(CART_KEY, JSON.stringify(cart));
  }, [cart]);

  const creditEnabled = Boolean(settings?.creditEnabled);
  const methods = creditEnabled ? [...PAYMENT_METHODS, CREDIT_METHOD] : [...PAYMENT_METHODS];
  const categories = ["Tous", ...new Set(products.map((product) => product.category))];
  const ranking = useMemo(() => popularity(sales), [sales]);
  const visible = products
    .filter((product) => {
      const haystack = normalize(`${product.name} ${product.barcode} ${product.category}`);
      const matchesQuery = !query.trim() || haystack.includes(normalize(query)) || product.barcode === query.trim();
      return matchesQuery && (category === "Tous" || product.category === category);
    })
    // The best sellers come first; ties keep the alphabetical order.
    .sort((a, b) => (ranking.get(b.id) ?? 0) - (ranking.get(a.id) ?? 0) || a.name.localeCompare(b.name, "fr"));
  const favorites = !query.trim() && category === "Tous"
    ? products.filter((product) => (ranking.get(product.id) ?? 0) > 0 && product.stockBase > 0).sort((a, b) => (ranking.get(b.id) ?? 0) - (ranking.get(a.id) ?? 0)).slice(0, 6)
    : [];
  const { shown: pageProducts, pager } = usePaging(visible, [12, 24, 48, 96], 24, "Produits par page", `${query}|${category}`);

  const lines = useMemo(() => cart.flatMap((item) => {
    const product = products.find((candidate) => candidate.id === item.productId);
    const unit = product?.units.find((candidate) => candidate.id === item.unitId);
    const quantity = Number.isFinite(item.quantity) && item.quantity >= 0 ? item.quantity : 0;
    if (!product || !unit) return [];
    return [{ item: { ...item, quantity }, product, unit, base: toBaseQuantity(quantity, unit.factor), total: Math.round(quantity * unit.salePrice) }];
  }), [cart, products]);

  const stockError = useMemo(() => {
    if (!lines.length) return null;
    try {
      const requests = [...aggregateBase(lines.map((line) => ({ productId: line.product.id, baseQuantity: line.base }))).entries()].map(([productId, baseQuantity]) => {
        const product = products.find((candidate) => candidate.id === productId);
        if (!product) throw new StockError("Produit introuvable.");
        return { product, baseQuantity };
      });
      assertEnoughStock(requests);
      if (lines.some((line) => !(line.item.quantity > 0))) return "Chaque quantité doit être supérieure à zéro.";
      return null;
    } catch (caught) {
      return caught instanceof Error ? caught.message : "Stock insuffisant.";
    }
  }, [lines, products]);

  const gross = lines.reduce((sum, line) => sum + line.total, 0);
  // A discount is the owner's: the field only exists for an owner on an owner device, and the dépôt checks it again.
  const discountTyped = canDiscount ? discountText.trim().replace(/\s/g, "") : "";
  const discountAmount = discountTyped === "" ? 0 : Number(discountTyped);
  const discountIssue =
    discountTyped === "" ? null
    : !Number.isInteger(discountAmount) || discountAmount <= 0 ? "La remise doit être un nombre entier de francs CFA."
    : discountAmount >= gross ? "La remise doit rester inférieure au total du ticket."
    : discountReason.trim().length < 3 ? "Indiquez le motif de la remise."
    : null;
  const discount = discountTyped !== "" && !discountIssue ? discountAmount : 0;
  const total = gross - discount;
  const issue = error || stockError || discountIssue;

  function addProduct(product: Product, unitId?: string, quantity = 1) {
    const unit = product.units.find((candidate) => candidate.id === unitId) ?? product.units.find((candidate) => candidate.factor === 1) ?? product.units[0];
    if (!unit) return;
    setCart((current) => {
      const index = current.findIndex((line) => line.productId === product.id && line.unitId === unit.id);
      if (index === -1) return [...current, { productId: product.id, unitId: unit.id, quantity }];
      const copy = current.slice();
      copy[index] = { ...copy[index], quantity: roundQtyInput(copy[index].quantity + quantity) };
      return copy;
    });
    // The cart no longer pops up over the list on a phone: the cashier keeps adding, the dock below shows what was added.
    setJustAdded(`${product.name}`);
    setError(null);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(12);
  }

  function onCode(code: string) {
    setScan(false);
    const product = products.find((candidate) => candidate.barcode === code);
    if (!product) {
      setUnknownCode(code);
      return;
    }
    if (product.units.length > 1) setPicker(product);
    else addProduct(product);
  }

  async function checkout() {
    const payloadLines: SaleLineInput[] = lines.map((line) => ({
      productId: line.product.id,
      productName: line.product.name,
      unitId: line.unit.id,
      unitName: line.unit.name,
      factor: line.unit.factor,
      quantity: line.item.quantity,
      unitPrice: line.unit.salePrice,
    }));
    const sale: SaleInput = {
      id: createId(),
      createdAt: new Date().toISOString(),
      sellerId: seller.id,
      sellerName: seller.name,
      paymentMethod: method,
      ...(isMobileMethod(method) && paymentRef.trim() ? { paymentRef: paymentRef.trim().slice(0, 40) } : {}),
      customerId: method === "credit" ? customerId : null,
      customerName: method === "credit" ? customers.find((customer) => customer.id === customerId)?.name ?? null : null,
      lines: payloadLines,
      ...(discount > 0 ? { discount, discountReason: discountReason.trim(), discountById: seller.id, discountByName: seller.name } : {}),
    };
    const message = validateSale(sale, creditEnabled);
    if (message || stockError) {
      setError(message || stockError);
      return;
    }
    setBusy(true);
    try {
      await saveSale(sale);
      setCart([]);
      setPaymentRef("");
      setDiscountText("");
      setDiscountReason("");
      setDone({ total, method, sale });
      setError(null);
      setOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "La vente n'a pas été enregistrée.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sale-layout">
      <section>
        <div className="page-head">
          <div>
            <h2>Vente</h2>
          </div>
        </div>
        <div className="toolbar">
          <input className="search" type="search" aria-label="Rechercher un produit" placeholder="Nom ou code-barres" value={query} onChange={(event) => setQuery(event.target.value)} />
          <button type="button" className="scan-btn" onClick={() => setScan(true)}>Scanner</button>
        </div>
        <div className="chips chips-wrap chips-scroll" aria-label="Catégories">
          {categories.map((item) => (
            <button key={item} type="button" className={item === category ? "chip on" : "chip"} onClick={() => setCategory(item)}>{item}</button>
          ))}
        </div>
        {unknownCode && (
          <p className="alert" role="alert">
            Aucun produit pour le code {unknownCode}.{" "}
            {seller.role === "owner" && <Link to={`/produits/nouveau?code=${encodeURIComponent(unknownCode)}`}>Créer ce produit</Link>}
          </p>
        )}
        {favorites.length > 0 && (
          <section aria-label="Meilleures ventes" style={{ marginTop: 10 }}>
            <p className="kicker">Meilleures ventes</p>
            <div className="chips chips-wrap chips-scroll" style={{ marginTop: 4 }}>
              {favorites.map((product) => (
                <button key={product.id} type="button" className="chip" onClick={() => addProduct(product)}>
                  {product.name} · {formatFcfa((product.units.find((unit) => unit.factor === 1) ?? product.units[0]).salePrice)}
                </button>
              ))}
            </div>
          </section>
        )}
        <div className="product-list" style={{ marginTop: 12 }}>
          {visible.length === 0 && <p className="muted">Aucun produit. {seller.role === "owner" ? <Link to="/produits/nouveau">Ajouter un article</Link> : "Demandez au gérant de remplir le catalogue."}</p>}
          {pageProducts.map((product) => {
            const base = product.units.find((unit) => unit.factor === 1) ?? product.units[0];
            const extra = product.units.filter((unit) => unit.id !== base.id);
            const state = stockStatus(product);
            return (
              <article key={product.id} className="product-card">
                <h3>{product.name}</h3>
                <div className="price">{formatFcfa(base.salePrice)}<div className="muted">/ {base.name}</div></div>
                <p className="meta">
                  {formatQtyUnit(product.stockBase, product.baseUnitName)}
                  {state === "out" && <> · <span className="badge danger">Rupture</span></>}
                  {state === "low" && <> · <span className="badge warn">Stock bas</span></>}
                </p>
                {extra.length > 0 && (
                  <div className="unit-quick" role="group" aria-label={`Autres unités de ${product.name}`}>
                    {extra.map((unit) => (
                      <button key={unit.id} type="button" className="chip" disabled={product.stockBase < unit.factor} onClick={() => addProduct(product, unit.id)} aria-label={`Ajouter 1 ${unit.name} de ${product.name}`}>
                        + {unit.name} · {formatFcfa(unit.salePrice)}
                      </button>
                    ))}
                  </div>
                )}
                <button type="button" aria-label={`Ajouter ${product.name}`} disabled={product.stockBase <= 0} onClick={() => addProduct(product)}>
                  {product.stockBase <= 0 ? "Rupture" : "Ajouter"}
                </button>
              </article>
            );
          })}
        </div>
        {pager}
      </section>
      <CartPanel
        open={open}
        lines={lines}
        method={method}
        methods={methods}
        customers={customers}
        customerId={customerId}
        paymentRef={paymentRef}
        onPaymentRef={setPaymentRef}
        creditEnabled={creditEnabled}
        total={total}
        gross={gross}
        discount={discount}
        canDiscount={canDiscount}
        discountText={discountText}
        discountReason={discountReason}
        onDiscountText={setDiscountText}
        onDiscountReason={setDiscountReason}
        issue={issue}
        busy={busy}
        onClose={() => setOpen(false)}
        onMethod={setMethod}
        onCustomer={setCustomerId}
        onQuantity={(productId, unitId, quantity) => {
          setCart((current) => current.map((line) => (line.productId === productId && line.unitId === unitId ? { ...line, quantity } : line)));
          setError(null);
        }}
        onRemove={(productId, unitId) => setCart((current) => current.filter((line) => !(line.productId === productId && line.unitId === unitId)))}
        onCheckout={() => void checkout()}
      />
      {lines.length > 0 && (
        <div className="cart-dock">
          <button type="button" className={justAdded ? "checkout just-added" : "checkout"} onClick={() => setOpen(true)}>
            {justAdded ? <span className="dock-added">✓ {justAdded}</span> : null}
            <span>Panier · {lines.length} article{lines.length > 1 ? "s" : ""} · {formatFcfa(total)}</span>
          </button>
        </div>
      )}
      {picker && (
        <UnitPicker
          product={picker}
          onClose={() => setPicker(null)}
          onAdd={(unitId, quantity) => {
            addProduct(picker, unitId, quantity);
            setPicker(null);
          }}
        />
      )}
      {scan && <BarcodeScanner onClose={() => setScan(false)} onDetect={onCode} />}
      {receipt && <Receipt sale={receipt} settings={settings} onClose={() => setReceipt(null)} />}
      {done && (
        <div className="modal-back">
          <div className="modal" role="dialog" aria-modal="true" aria-label="Vente enregistrée">
            <p className="kicker">{paymentLabel(done.method)}</p>
            <h2>Vente enregistrée</h2>
            <p className="money">{formatFcfa(done.total)}</p>
            <button type="button" className="primary" onClick={() => { setReceipt(done.sale); setDone(null); }}>Voir le reçu</button>
            <button type="button" className="primary green" onClick={() => setDone(null)}>Nouvelle vente</button>
          </div>
        </div>
      )}
    </div>
  );
}

function CartPanel(props: {
  open: boolean;
  lines: Array<{ item: CartLine; product: Product; unit: Product["units"][number]; base: number; total: number }>;
  method: PaymentMethod;
  methods: { id: PaymentMethod; label: string }[];
  customers: { id: string; name: string }[];
  customerId: string;
  paymentRef: string;
  onPaymentRef: (value: string) => void;
  creditEnabled: boolean;
  total: number;
  gross: number;
  discount: number;
  canDiscount: boolean;
  discountText: string;
  discountReason: string;
  onDiscountText: (value: string) => void;
  onDiscountReason: (value: string) => void;
  issue: string | null;
  busy: boolean;
  onClose: () => void;
  onMethod: (method: PaymentMethod) => void;
  onCustomer: (id: string) => void;
  onQuantity: (productId: string, unitId: string, quantity: number) => void;
  onRemove: (productId: string, unitId: string) => void;
  onCheckout: () => void;
}) {
  return (
    <aside className={props.open ? "cart-panel is-open" : "cart-panel"} aria-label="Panier">
      <div className="sheet-handle" />
      <div className="row-between">
        <h2>Panier</h2>
        <button type="button" className="text-btn close-mobile" onClick={props.onClose}>Fermer</button>
      </div>
      {props.lines.length === 0 && <p className="muted">Ajoutez des produits pour encaisser.</p>}
      {props.lines.map((line) => (
        <div className="cart-line" key={`${line.product.id}-${line.unit.id}`}>
          <div>
            <strong>{line.product.name}</strong>
            <div className="muted">{line.unit.name} · {formatFcfa(line.unit.salePrice)}</div>
          </div>
          <strong>{formatFcfa(line.total)}</strong>
          <div className="qty">
            <button type="button" aria-label={`Diminuer ${line.product.name}`} onClick={() => props.onQuantity(line.product.id, line.unit.id, roundQtyInput(line.item.quantity - 1))}>-</button>
            <input
              aria-label={`Quantité de ${line.product.name}`}
              type="number"
              min={0}
              step="any"
              value={line.item.quantity}
              onChange={(event) => {
                const value = Number(event.target.value);
                props.onQuantity(line.product.id, line.unit.id, Number.isFinite(value) ? value : 0);
              }}
            />
            <button type="button" aria-label={`Augmenter ${line.product.name}`} onClick={() => props.onQuantity(line.product.id, line.unit.id, roundQtyInput(line.item.quantity + 1))}>+</button>
          </div>
          <button type="button" className="text-btn" onClick={() => props.onRemove(line.product.id, line.unit.id)}>Retirer</button>
        </div>
      ))}
      <div className="pay-grid" role="group" aria-label="Mode de paiement">
        {props.methods.map((item) => (
          <button key={item.id} type="button" className={props.method === item.id ? "pay on" : "pay"} aria-pressed={props.method === item.id} onClick={() => props.onMethod(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      {isMobileMethod(props.method) && (
        <label className="field">
          <span>Référence de transaction (facultatif)</span>
          <input value={props.paymentRef} onChange={(event) => props.onPaymentRef(event.target.value)} maxLength={40} autoComplete="off" autoCapitalize="characters" placeholder="Ex. code reçu par SMS" aria-label="Référence de transaction" />
        </label>
      )}
      {props.method === "credit" && (
        props.customers.length === 0 ? (
          <p className="alert">Ajoutez un client dans Crédit avant une vente à crédit.</p>
        ) : (
          <label className="field">
            <span>Client</span>
            <select value={props.customerId} onChange={(event) => props.onCustomer(event.target.value)} aria-label="Client">
              <option value="">Choisir…</option>
              {props.customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
            </select>
          </label>
        )
      )}
      {props.canDiscount && props.lines.length > 0 && (
        <details className="discount-box" open={props.discountText !== ""}>
          <summary>Remise sur le ticket (gérant)</summary>
          <label className="field">
            <span>Montant de la remise (F CFA)</span>
            <input aria-label="Montant de la remise" inputMode="numeric" value={props.discountText} onChange={(event) => props.onDiscountText(event.target.value)} placeholder="Ex. 500" />
          </label>
          <div className="chips" role="group" aria-label="Remise en pourcentage" style={{ marginBottom: 8 }}>
            {[5, 10, 20].map((percent) => (
              <button key={percent} type="button" className="chip" onClick={() => props.onDiscountText(String(Math.round((props.gross * percent) / 100)))}>{percent} %</button>
            ))}
          </div>
          <label className="field">
            <span>Motif (obligatoire)</span>
            <input aria-label="Motif de la remise" value={props.discountReason} onChange={(event) => props.onDiscountReason(event.target.value)} maxLength={120} placeholder="Ex. client fidèle" />
          </label>
        </details>
      )}
      {props.issue && <p className="alert" role="alert">{props.issue}</p>}
      {props.discount > 0 && (
        <>
          <div className="total-row"><span>Sous-total</span><span>{formatFcfa(props.gross)}</span></div>
          <div className="total-row"><span>Remise</span><span>−{formatFcfa(props.discount)}</span></div>
        </>
      )}
      <div className="total-row">
        <span>Total</span>
        <strong>{formatFcfa(props.total)}</strong>
      </div>
      <button type="button" className="checkout" disabled={props.busy || props.lines.length === 0 || Boolean(props.issue)} onClick={props.onCheckout}>
        {props.busy ? "Enregistrement…" : `Encaisser ${formatFcfa(props.total)}`}
      </button>
    </aside>
  );
}

function UnitPicker({ product, onClose, onAdd }: { product: Product; onClose: () => void; onAdd: (unitId: string, quantity: number) => void }) {
  const [unitId, setUnitId] = useState(product.units[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const unit = product.units.find((candidate) => candidate.id === unitId) ?? product.units[0];
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="unit-title" onClick={(event) => event.stopPropagation()}>
        <h2 id="unit-title">{product.name}</h2>
        <p className="lede">En stock : {formatQtyUnit(product.stockBase, product.baseUnitName)}</p>
        <div className="seller-pick">
          {product.units.map((candidate) => (
            <button key={candidate.id} type="button" className={candidate.id === unitId ? "choice on" : "choice"} onClick={() => setUnitId(candidate.id)}>
              <span>{candidate.name}<br /><small>1 = {formatQty(candidate.factor)} {product.baseUnitName}</small></span>
              <strong>{formatFcfa(candidate.salePrice)}</strong>
            </button>
          ))}
        </div>
        <label className="field">
          <span>Quantité</span>
          <input type="number" min={0} step="any" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} />
        </label>
        <div className="actions">
          <button type="button" className="primary green" onClick={() => unit && onAdd(unit.id, quantity)}>Ajouter au panier</button>
          <button type="button" className="text-btn" onClick={onClose}>Annuler</button>
        </div>
      </div>
    </div>
  );
}

function readCart(): CartLine[] {
  try {
    const raw = sessionStorage.getItem(CART_KEY);
    const parsed = raw ? JSON.parse(raw) as CartLine[] : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

function roundQtyInput(value: number): number {
  return Math.max(0, Math.round(value * 1000) / 1000);
}
