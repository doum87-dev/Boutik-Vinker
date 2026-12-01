import { useEffect, useState } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "./db/db";
import { CreditPage } from "./ui/Credit";
import { DashboardPage } from "./ui/Dashboard";
import { DayClosePage } from "./ui/DayClose";
import { ExpensesPage } from "./ui/Expenses";
import { ImportProductsPage } from "./ui/ImportProducts";
import { Layout } from "./ui/Layout";
import { MorePage } from "./ui/More";
import { Onboarding } from "./ui/Onboarding";
import { PinLock } from "./ui/PinLock";
import { ProductFormPage, ProductsPage } from "./ui/Products";
import { SalePage } from "./ui/Sale";
import { SalesHistoryPage } from "./ui/SalesHistory";
import { ReportsPage } from "./ui/Reports";
import { SellersPage } from "./ui/Sellers";
import { SettingsPage } from "./ui/Settings";
import { StockPage } from "./ui/Stock";
import { readSessionId, SessionProvider, writeSessionId } from "./ui/session";
import { SyncProvider } from "./ui/sync-context";
import { cacheLogo, readCachedLogo } from "./ui/logoCache";
import { Mark } from "./ui/icons";

export default function App() {
  const ready = useLiveQuery(async () => {
    const [sellers, settings] = await Promise.all([db.sellers.toArray(), db.settings.get("main")]);
    return { sellers, settings: settings ?? null };
  }, []);
  const [sellerId, setSellerId] = useState<string | null>(() => readSessionId());

  const loaded = ready !== undefined;
  const logo = ready?.settings?.logo;
  useEffect(() => {
    if (loaded) cacheLogo(logo);
  }, [loaded, logo]);

  if (!ready) {
    const cached = readCachedLogo();
    return (
      <div className="splash">
        <div>
          {cached && <Mark logo={cached} large />}
          <strong className="wordmark" style={{ fontSize: "2.4rem" }}>Boutik-Vinker</strong>
          <p className="lede">Ouverture de la caisse…</p>
        </div>
      </div>
    );
  }

  const seller = ready.sellers.find((item) => item.id === sellerId && item.active) ?? null;
  const enter = (id: string) => {
    writeSessionId(id);
    setSellerId(id);
  };
  const lock = () => {
    writeSessionId(null);
    setSellerId(null);
  };

  if (!ready.sellers.some((item) => item.role === "owner")) return <Onboarding onEnter={enter} />;
  if (!seller) return <PinLock sellers={ready.sellers} storeName={ready.settings?.storeName ?? "Boutik-Vinker"} logo={ready.settings?.logo} onEnter={enter} />;

  return (
    <SessionProvider value={{ seller, settings: ready.settings, lock }}>
      <SyncProvider>
        <HashRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<DashboardPage />} />
              <Route path="vente" element={<SalePage />} />
              <Route path="ventes" element={<SalesHistoryPage />} />
              <Route path="produits" element={<ProductsPage />} />
              <Route path="produits/nouveau" element={<ProductFormPage />} />
              <Route path="produits/import" element={<ImportProductsPage />} />
              <Route path="produits/:id" element={<ProductFormPage />} />
              <Route path="stock" element={<StockPage />} />
              <Route path="credit" element={<CreditPage />} />
              <Route path="depenses" element={<ExpensesPage />} />
              <Route path="rapports" element={<ReportsPage />} />
              <Route path="pointage" element={<DayClosePage />} />
              <Route path="vendeurs" element={<SellersPage />} />
              <Route path="reglages" element={<SettingsPage />} />
              <Route path="plus" element={<MorePage />} />
            </Route>
          </Routes>
        </HashRouter>
      </SyncProvider>
    </SessionProvider>
  );
}
