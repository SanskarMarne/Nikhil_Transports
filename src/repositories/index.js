import { BusinessProfileRepository } from './businessProfileRepo.js';
import { CompanyRepository } from './companyRepo.js';
import { VehicleRepository } from './vehicleRepo.js';
import { DailyTripFileRepository } from './dailyTripFileRepo.js';
import { TripRepository } from './tripRepo.js';
import { TripPaymentRepository } from './tripPaymentRepo.js';
import { BillFolderRepository } from './billFolderRepo.js';
import {
  BillRepository,
  BillLineItemRepository,
  BillTripLinkRepository,
  MonthlyBillTripSnapshotRepository
} from './billRepo.js';
import { InvoiceSequenceRepository } from './invoiceSequenceRepo.js';
import { AssetRepository } from './assetRepo.js';
import { SettingsRepository } from './settingsRepo.js';
import { BackupHistoryRepository, ChangeJournalRepository } from './backupHistoryRepo.js';

export function createRepositories(options = {}) {
  return {
    businessProfile: new BusinessProfileRepository(options),
    companies: new CompanyRepository(options),
    vehicles: new VehicleRepository(options),
    dailyTripFiles: new DailyTripFileRepository(options),
    trips: new TripRepository(options),
    tripPayments: new TripPaymentRepository(options),
    billFolders: new BillFolderRepository(options),
    bills: new BillRepository(options),
    billLineItems: new BillLineItemRepository(options),
    billTripLinks: new BillTripLinkRepository(options),
    monthlyBillSnapshots: new MonthlyBillTripSnapshotRepository(options),
    invoiceSequences: new InvoiceSequenceRepository(options),
    assets: new AssetRepository(options),
    settings: new SettingsRepository(options),
    backupHistory: new BackupHistoryRepository(options),
    changeJournal: new ChangeJournalRepository(options)
  };
}
