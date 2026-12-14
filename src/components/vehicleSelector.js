import { clearElement, el } from '../utils/sanitize.js';

/**
 * Format a saved Vehicle Master option consistently as "<Type> | <Number>".
 * @param {{ vehicle_type?: string, vehicle_number?: string }} vehicle
 * @returns {string}
 */
export function formatVehicleOptionLabel(vehicle) {
  const type = String(vehicle?.vehicle_type || '').trim();
  const number = String(vehicle?.vehicle_number || '').trim();
  if (type && number) return `${type} | ${number}`;
  return number || type || '';
}

/**
 * Filter saved Vehicle Master records by vehicle number or vehicle type (case-insensitive).
 * @param {Array<{ id: string, vehicle_type: string, vehicle_number: string }>} vehicles
 * @param {string} query
 */
export function filterVehicleOptions(vehicles = [], query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return vehicles;
  return vehicles.filter((v) => {
    const label = formatVehicleOptionLabel(v).toLowerCase();
    return (
      String(v.vehicle_number || '').toLowerCase().includes(q) ||
      String(v.vehicle_type || '').toLowerCase().includes(q) ||
      label.includes(q)
    );
  });
}

/**
 * Build a searchable dropdown control populated from Vehicle Master data.
 * Selecting a vehicle auto-fills its exact Vehicle Type and Vehicle Number via `onSelectVehicle`.
 */
export function createVehicleMasterDropdown({
  vehicles = [],
  inputId = '',
  placeholder = 'Select or search saved vehicle (Type | Number)…',
  initialVehicle = null,
  disabled = false,
  onSelectVehicle
}) {
  let selectedId = initialVehicle?.id || null;
  let selectedLabel = initialVehicle ? formatVehicleOptionLabel(initialVehicle) : '';

  const searchInput = el('input', {
    className: 'input',
    attrs: {
      ...(inputId ? { id: inputId } : {}),
      type: 'text',
      autocomplete: 'off',
      placeholder,
      disabled,
      value: selectedLabel
    }
  });

  const dropdownList = el('div', {
    className: 'searchable-select-dropdown',
    attrs: { hidden: true, role: 'listbox' }
  });

  function renderOptions(filterText = '') {
    clearElement(dropdownList);
    const filtered = filterVehicleOptions(vehicles, filterText);

    if (filtered.length === 0) {
      dropdownList.appendChild(
        el('div', {
          className: 'form-help',
          text:
            vehicles.length === 0
              ? 'No active vehicles saved in Vehicle Master.'
              : 'No matching active vehicles found.',
          attrs: { style: 'padding: 10px 12px;' }
        })
      );
      return;
    }

    for (const vehicle of filtered) {
      const label = formatVehicleOptionLabel(vehicle);
      const isSelected = selectedId === vehicle.id;
      dropdownList.appendChild(
        el('button', {
          className: `searchable-select-option ${isSelected ? 'is-selected' : ''}`.trim(),
          text: label,
          attrs: { type: 'button', role: 'option', 'aria-selected': String(isSelected) },
          on: {
            mousedown: (e) => {
              e.preventDefault();
              selectedId = vehicle.id;
              selectedLabel = label;
              searchInput.value = label;
              dropdownList.hidden = true;
              onSelectVehicle?.({
                id: vehicle.id,
                vehicle_type: vehicle.vehicle_type,
                vehicle_number: vehicle.vehicle_number
              });
            }
          }
        })
      );
    }
  }

  searchInput.addEventListener('focus', () => {
    if (disabled) return;
    const queryForOpen =
      selectedId && searchInput.value === selectedLabel ? '' : searchInput.value;
    renderOptions(queryForOpen);
    dropdownList.hidden = false;
  });

  searchInput.addEventListener('input', () => {
    if (disabled) return;
    if (selectedId && searchInput.value !== selectedLabel) {
      selectedId = null;
      selectedLabel = '';
    }
    renderOptions(searchInput.value);
    dropdownList.hidden = false;
  });

  searchInput.addEventListener('blur', () => {
    setTimeout(() => {
      dropdownList.hidden = true;
    }, 150);
  });

  const wrap = el('div', { className: 'searchable-select-wrap' }, [searchInput, dropdownList]);

  return {
    element: wrap,
    input: searchInput,
    syncFromValues(vehicleType, vehicleNumber) {
      const normalizedNum = String(vehicleNumber || '').trim().toUpperCase();
      const matched = vehicles.find(
        (v) =>
          String(v.vehicle_number || '').trim().toUpperCase() === normalizedNum &&
          (!vehicleType || String(v.vehicle_type || '').trim() === String(vehicleType).trim())
      );
      if (matched) {
        selectedId = matched.id;
        selectedLabel = formatVehicleOptionLabel(matched);
        searchInput.value = selectedLabel;
      } else {
        selectedId = null;
        selectedLabel = '';
        searchInput.value = '';
      }
    }
  };
}
