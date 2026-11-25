import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Navbar } from "./components/Navbar";
import { GuestPortalPage } from "./pages/GuestPortalPage";
import { KioskPage } from "./pages/KioskPage";
import { OverviewPage } from "./pages/OverviewPage";
import { ResponderPage } from "./pages/ResponderPage";
import { StaffCommandPage } from "./pages/StaffCommandPage";

export function App() {
  return (
    <BrowserRouter>
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/kiosk" element={<KioskPage />} />
          <Route path="/guest" element={<GuestPortalPage />} />
          <Route path="/staff" element={<StaffCommandPage />} />
          <Route path="/responder" element={<ResponderPage />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}
