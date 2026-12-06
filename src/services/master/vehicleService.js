import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { normalizeText } from '../../utils/sanitize.js';
import { requireNonEmptyString, validateMaxLength } from '../../utils/validators.js';

/**
 * Normalize a vehicle registration number for duplicate detection (e.g. "MH-04 AB 1234" -> "MH04AB1234").
 */
export function normalizeVehicleNumber(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

export function formatVehicleNumberDisplay(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

export function createVehicleService({ repos }) {
  async function listVehicles({ search = '', status = 'ACTIVE' } = {}) {
    const all = await repos.vehicles.getAll();
    const query = normalizeText(search).toLowerCase();
    const queryNormalized = normalizeVehicleNumber(search).toLowerCase();

    return all
      .filter((vehicle) => {
        if (status === 'ACTIVE' && vehicle.is_active === false) return false;
        if (status === 'INACTIVE' && vehicle.is_active !== false) return false;
        if (!query) return true;

        return (
          vehicle.vehicle_type.toLowerCase().includes(query) ||
          vehicle.vehicle_number.toLowerCase().includes(query) ||
          (vehicle.vehicle_number_normalized || '').toLowerCase().includes(queryNormalized)
        );
      })
      .sort((a, b) => a.vehicle_number.localeCompare(b.vehicle_number));
  }

  async function createVehicle(input) {
    const vehicleType = validateMaxLength(
      requireNonEmptyString(input.vehicle_type, 'Vehicle Type'),
      80,
      'Vehicle Type'
    );
    const vehicleNumber = validateMaxLength(
      formatVehicleNumberDisplay(requireNonEmptyString(input.vehicle_number, 'Vehicle Number')),
      30,
      'Vehicle Number'
    );
    const normalized = normalizeVehicleNumber(vehicleNumber);
    if (normalized.length < 4) {
      throw new ValidationError('Vehicle Number must contain at least 4 alphanumeric characters.');
    }

    const existing = await repos.vehicles.findByIndex('by_number', normalized, {
      includeDeleted: true
    });
    if (existing.length > 0) {
      throw new ConflictError(`Vehicle "${vehicleNumber}" already exists.`);
    }

    return repos.vehicles.create({
      vehicle_type: vehicleType,
      vehicle_number: vehicleNumber,
      vehicle_number_normalized: normalized,
      is_active: true
    });
  }

  async function updateVehicle(id, input) {
    const existing = await repos.vehicles.getById(id);
    if (!existing) {
      throw new NotFoundError('Vehicle record not found.');
    }

    const vehicleType = validateMaxLength(
      requireNonEmptyString(input.vehicle_type, 'Vehicle Type'),
      80,
      'Vehicle Type'
    );
    const vehicleNumber = validateMaxLength(
      formatVehicleNumberDisplay(requireNonEmptyString(input.vehicle_number, 'Vehicle Number')),
      30,
      'Vehicle Number'
    );
    const normalized = normalizeVehicleNumber(vehicleNumber);
    if (normalized.length < 4) {
      throw new ValidationError('Vehicle Number must contain at least 4 alphanumeric characters.');
    }

    const matches = await repos.vehicles.findByIndex('by_number', normalized, {
      includeDeleted: true
    });
    if (matches.some((v) => v.id !== id)) {
      throw new ConflictError(`Another vehicle with number "${vehicleNumber}" already exists.`);
    }

    return repos.vehicles.update(id, {
      vehicle_type: vehicleType,
      vehicle_number: vehicleNumber,
      vehicle_number_normalized: normalized
    });
  }

  async function setVehicleActive(id, isActive) {
    return repos.vehicles.update(id, { is_active: Boolean(isActive) });
  }

  return {
    listVehicles,
    createVehicle,
    updateVehicle,
    setVehicleActive
  };
}
