import { lazy, Suspense, useEffect } from "react";
import { useStore } from "./lib/store";
import TopHud from "./components/TopHud";
import ScanScreen from "./components/ScanScreen";
import Legend from "./components/Legend";
import Drawer from "./components/Drawer";
import SearchPalette from "./components/SearchPalette";
import CleanupModal from "./components/CleanupModal";
import DevSettings from "./components/DevSettings";
import Toasts from "./components/Toasts";
import ScanProgressBar from "./components/ScanProgressBar";
import Inspector from "./components/Inspector";
import TrashConfirm from "./components/TrashConfirm";

import { LabelOverlay } from "./three/labelStore";

const Cosmos = lazy(() => import("./three/Cosmos"));

export default function App() {
  const init = useStore((s) => s.init);
  const phase = useStore((s) => s.phase);
  const view = useStore((s) => s.view);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState();
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      const modal = st.searchOpen || st.cleanupOpen || st.settingsOpen || st.trashRequest !== null;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (st.view) st.set({ searchOpen: !st.searchOpen });
      } else if (e.key === "Escape") {
        if (modal) st.set({ searchOpen: false, cleanupOpen: false, settingsOpen: false, trashRequest: null });
        else if (st.selectedId !== null || st.selectedFile !== null) st.set({ selectedId: null, selectedFile: null });
      } else if (typing || modal || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      } else if (e.key === " " && st.view) {
        e.preventDefault();
        st.togglePaused();
      } else if (e.key.toLowerCase() === "h" && st.view) {
        st.goHome();
      } else if (e.key.toLowerCase() === "t" && st.view) {
        st.setDrawerOpen(!st.drawerOpen);
      } else if (e.key === "Backspace" && st.view?.parent_id != null) {
        void st.navigate(st.view.parent_id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="relative h-full w-full">
      {view ? (
        <>
          <div className="absolute inset-0">
            <Suspense fallback={null}>
              <Cosmos />
            </Suspense>
            <LabelOverlay />
          </div>
          <TopHud />
          <Inspector />
          <Legend />
          <Drawer />
          {phase === "scanning" && <ScanProgressBar />}
        </>
      ) : (
        <ScanScreen />
      )}
      <SearchPalette />
      <CleanupModal />
      <DevSettings />
      <TrashConfirm />
      <Toasts />
    </div>
  );
}
