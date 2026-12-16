import { Route, Routes } from 'react-router'
import PublicLayout from './components/PublicLayout.jsx'
import AgendaPage from './pages/AgendaPage.jsx'
import HomePage from './pages/HomePage.jsx'
import ProfilePage from './pages/ProfilePage.jsx'
import ContactPage from './pages/ContactPage.jsx'
import InfaqConfirmationPage from './pages/InfaqConfirmationPage.jsx'
import FinancialReportPage from './pages/FinancialReportPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import AdminLoginPage from './pages/AdminLoginPage.jsx'
import AdminLayout from './components/AdminLayout.jsx'
import AdminDashboardPage from './pages/AdminDashboardPage.jsx'
import AdminFundsPage from './pages/AdminFundsPage.jsx'
import AdminCategoriesPage from './pages/AdminCategoriesPage.jsx'
import AdminProfilePage from './pages/AdminProfilePage.jsx'
import AdminProfileContentPage from './pages/AdminProfileContentPage.jsx'
import AdminAgendaPage from './pages/AdminAgendaPage.jsx'
import AdminWebsiteSettingsPage from './pages/AdminWebsiteSettingsPage.jsx'
import AdminAccountsPage from './pages/AdminAccountsPage.jsx'
import AdminReportAccessPage from './pages/AdminReportAccessPage.jsx'
import AdminActivityLogPage from './pages/AdminActivityLogPage.jsx'
import AdminReceiptPage from './pages/AdminReceiptPage.jsx'
import AdminInfaqConfirmationPage from './pages/AdminInfaqConfirmationPage.jsx'
import AdminFinanceReportPage from './pages/AdminFinanceReportPage.jsx'
import AdminTransactionPage from './pages/AdminTransactionPage.jsx'
import AdminTransferDetailPage from './pages/AdminTransferDetailPage.jsx'
import AdminDonationPage from './pages/AdminDonationPage.jsx'
import AdminReportDownloadPage from './pages/AdminReportDownloadPage.jsx'

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<HomePage />} />
        <Route path="agenda" element={<AgendaPage />} />
        <Route path="profil" element={<ProfilePage />} />
        <Route path="kontak" element={<ContactPage />} />
        <Route path="konfirmasi-infaq" element={<InfaqConfirmationPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route path="laporan-keuangan" element={<FinancialReportPage />} />
      <Route path="admin/login" element={<AdminLoginPage />} />
      <Route path="admin" element={<AdminLayout />}>
        <Route path="dashboard" element={<AdminDashboardPage />} />
        <Route path="kelola-dana" element={<AdminFundsPage />} />
        <Route path="kelola-dana/transfer/:id" element={<AdminTransferDetailPage />} />
        <Route path="kategori-dana" element={<AdminCategoriesPage />} />
        <Route path="profil-masjid" element={<AdminProfilePage />} />
        <Route path="konten-profil" element={<AdminProfileContentPage />} />
        <Route path="agenda" element={<AdminAgendaPage />} />
        <Route path="kontak-pengaturan" element={<AdminWebsiteSettingsPage />} />
        <Route path="donasi" element={<AdminDonationPage />} />
        <Route path="kelola-akun" element={<AdminAccountsPage />} />
        <Route path="kode-akses-laporan" element={<AdminReportAccessPage />} />
        <Route path="activity-log" element={<AdminActivityLogPage />} />
        <Route path="kwitansi" element={<AdminReceiptPage />} />
        <Route path="konfirmasi-infaq" element={<AdminInfaqConfirmationPage />} />
        <Route path="laporan" element={<AdminFinanceReportPage />} />
        <Route path="laporan/unduh" element={<AdminReportDownloadPage />} />
        <Route path="laporan/unduh/pratinjau" element={<AdminReportDownloadPage preview />} />
        <Route path="laporan/transaksi/:id" element={<AdminTransactionPage />} />
        <Route path="laporan/transaksi/:id/edit" element={<AdminTransactionPage edit />} />
      </Route>
    </Routes>
  )
}
