import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { normalizeText } from '../../utils/sanitize.js';
import {
  normalizeCode,
  requireNonEmptyString,
  validateEnum,
  validateMaxLength
} from '../../utils/validators.js';

export const COMPANY_TYPES = Object.freeze(['LOCAL', 'MONTHLY']);

const AUTO_CODE_REGEX = /^COM-(\d+)$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function createCompanyService({ repos }) {
  /**
   * Generate the next unique sequential Company ID (`COM-001`, `COM-002`, ...)
   * scanning all existing companies (including soft-deleted records) so codes never repeat.
   * @returns {Promise<string>}
   */
  async function generateNextCompanyCode() {
    const all = await repos.companies.getAll({ includeDeleted: true });
    let maxSeq = 0;
    for (const company of all) {
      const match = AUTO_CODE_REGEX.exec(String(company.company_code || '').toUpperCase());
      if (match) {
        const num = Number(match[1]);
        if (Number.isInteger(num) && num > maxSeq) {
          maxSeq = num;
        }
      }
    }

    let candidateNum = maxSeq + 1;
    // Double-check against collision in case of unusual custom codes.
    const existingCodes = new Set(all.map((c) => String(c.company_code || '').toUpperCase()));
    while (existingCodes.has(`COM-${String(candidateNum).padStart(3, '0')}`)) {
      candidateNum += 1;
    }
    return `COM-${String(candidateNum).padStart(3, '0')}`;
  }

  async function listCompanies({ search = '', type = 'ALL', status = 'ACTIVE' } = {}) {
    const all = await repos.companies.getAll();
    const query = normalizeText(search).toLowerCase();

    return all
      .filter((company) => {
        if (status === 'ACTIVE' && company.is_active === false) return false;
        if (status === 'INACTIVE' && company.is_active !== false) return false;
        if (type !== 'ALL' && company.company_type !== type) return false;
        if (!query) return true;

        return (
          company.company_code.toLowerCase().includes(query) ||
          company.name.toLowerCase().includes(query) ||
          (company.contact_person || '').toLowerCase().includes(query) ||
          (company.mobile || '').toLowerCase().includes(query) ||
          (company.address || '').toLowerCase().includes(query)
        );
      })
      .sort((a, b) => a.company_code.localeCompare(b.company_code));
  }

  async function getByCode(companyCode) {
    return repos.companies.findByCode(companyCode);
  }

  async function createCompany(input) {
    const rawCode = normalizeText(input.company_code);
    const companyCode = rawCode
      ? normalizeCode(rawCode, 'Company ID / Code')
      : await generateNextCompanyCode();

    const name = validateMaxLength(requireNonEmptyString(input.name, 'Company Name'), 150, 'Company Name');
    const companyType = validateEnum(input.company_type, COMPANY_TYPES, 'Company Type');
    const contactPerson = validateMaxLength(normalizeText(input.contact_person), 100, 'Contact Person');
    const mobile = validateMaxLength(normalizeText(input.mobile), 30, 'Contact Number');
    const address = validateMaxLength(normalizeText(input.address), 400, 'Address');
    const gstin = normalizeText(input.gstin).toUpperCase();
    if (gstin && !GSTIN_REGEX.test(gstin)) {
      throw new ValidationError(
        'Company GSTIN must follow the valid 15-character format (e.g. 27AAAAA0000A1Z5).'
      );
    }

    const existing = await repos.companies.findByCode(companyCode, { includeDeleted: true });
    if (existing) {
      throw new ConflictError(`Company ID "${companyCode}" already exists.`);
    }

    return repos.companies.create({
      company_code: companyCode,
      name,
      contact_person: contactPerson,
      mobile,
      address,
      gstin,
      company_type: companyType,
      is_active: true
    });
  }

  async function updateCompany(id, input) {
    const existing = await repos.companies.getById(id);
    if (!existing) {
      throw new NotFoundError('Company record not found.');
    }

    // Company IDs (company_code) are permanent per AGENTS.md §6.
    const requestedCode = input.company_code
      ? normalizeCode(input.company_code, 'Company ID / Code')
      : existing.company_code;
    if (requestedCode !== existing.company_code) {
      throw new ConflictError('Company ID is permanent and cannot be changed once created.');
    }

    const name = validateMaxLength(requireNonEmptyString(input.name, 'Company Name'), 150, 'Company Name');
    const companyType = validateEnum(input.company_type, COMPANY_TYPES, 'Company Type');
    const contactPerson = validateMaxLength(normalizeText(input.contact_person), 100, 'Contact Person');
    const mobile = validateMaxLength(normalizeText(input.mobile), 30, 'Contact Number');
    const address = validateMaxLength(normalizeText(input.address), 400, 'Address');
    const gstin =
      input.gstin !== undefined
        ? normalizeText(input.gstin).toUpperCase()
        : existing.gstin || '';
    if (gstin && !GSTIN_REGEX.test(gstin)) {
      throw new ValidationError(
        'Company GSTIN must follow the valid 15-character format (e.g. 27AAAAA0000A1Z5).'
      );
    }

    return repos.companies.update(id, {
      name,
      contact_person: contactPerson,
      mobile,
      address,
      gstin,
      company_type: companyType
    });
  }

  async function setCompanyActive(id, isActive) {
    return repos.companies.update(id, { is_active: Boolean(isActive) });
  }

  return {
    generateNextCompanyCode,
    listCompanies,
    getByCode,
    createCompany,
    updateCompany,
    setCompanyActive
  };
}
