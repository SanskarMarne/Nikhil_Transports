export const ROUTES = Object.freeze([
  {
    id: 'dashboard',
    label: 'Dashboard',
    shortLabel: 'Home',
    section: 'Overview',
    phase: 'Phase 1',
    description: 'Device status, storage health, and quick navigation.'
  },
  {
    id: 'bills',
    label: 'Bill Management',
    shortLabel: 'Bills',
    section: 'Billing & Trips',
    phase: 'Ready',
    description: 'Bill statistics, invoice numbering readiness, and billing workflows.'
  },
  {
    id: 'local-bill',
    label: 'Create Local Bill',
    shortLabel: 'Local Bill',
    section: 'Billing & Trips',
    phase: 'Phase 4 · Stage 2',
    description: 'Manual local transportation invoice and single-page A4 PDF.'
  },
  {
    id: 'monthly-bill',
    label: 'Create Monthly Bill',
    shortLabel: 'Monthly',
    section: 'Billing & Trips',
    phase: 'Phase 4 · Stage 3',
    description: 'Company monthly invoice with snapshotted supporting trip pages.'
  },
  {
    id: 'daily-trips',
    label: 'Daily Trips',
    shortLabel: 'Trips',
    section: 'Billing & Trips',
    phase: 'Ready',
    description: 'Year / Month / Entry Date trip logs and payment ledger.'
  },
  {
    id: 'all-bills',
    label: 'All Bills',
    shortLabel: 'All Bills',
    section: 'Billing & Trips',
    phase: 'Phase 5',
    description: 'Search and manage all saved invoices across folders.'
  },
  {
    id: 'folders',
    label: 'My Folders',
    shortLabel: 'Folders',
    section: 'Billing & Trips',
    phase: 'Phase 5',
    description: 'Organise bills into folders and Unfiled.'
  },
  {
    id: 'companies',
    label: 'Company Management',
    shortLabel: 'Companies',
    section: 'Master Data',
    phase: 'Ready',
    description: 'Maintain LOCAL and MONTHLY customer company records.'
  },
  {
    id: 'vehicles',
    label: 'Vehicle Management',
    shortLabel: 'Vehicles',
    section: 'Master Data',
    phase: 'Ready',
    description: 'Maintain registered transport vehicles and types.'
  },
  {
    id: 'backup-restore',
    label: 'Backup & Restore',
    shortLabel: 'Backup',
    section: 'System',
    phase: 'Phase 7',
    description: 'Encrypted local ZIP backups, schedule checks, and staged restore.'
  },
  {
    id: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    section: 'System',
    phase: 'Ready',
    description: 'Business profile, logo, proprietor stamp/signature, and invoice defaults.'
  }
]);

export const MOBILE_QUICK_ROUTE_IDS = ['dashboard', 'local-bill', 'daily-trips', 'all-bills'];

export function getRouteById(routeId) {
  return ROUTES.find((r) => r.id === routeId) || ROUTES[0];
}
