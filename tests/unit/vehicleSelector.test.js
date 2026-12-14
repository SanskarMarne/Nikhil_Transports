import { describe, expect, it } from 'vitest';
import {
  filterVehicleOptions,
  formatVehicleOptionLabel
} from '../../src/components/vehicleSelector.js';

describe('Vehicle Master Dropdown Selector helpers', () => {
  const sampleVehicles = [
    { id: 'v1', vehicle_type: 'Truck', vehicle_number: 'MH-12-AB-1234', status: 'ACTIVE' },
    { id: 'v2', vehicle_type: 'Pickup', vehicle_number: 'MH-14-CD-5678', status: 'ACTIVE' },
    { id: 'v3', vehicle_type: 'Trailer', vehicle_number: 'GJ-05-EF-9012', status: 'ACTIVE' }
  ];

  it('formats saved Vehicle Master options cleanly as "Type | Number"', () => {
    expect(formatVehicleOptionLabel(sampleVehicles[0])).toBe('Truck | MH-12-AB-1234');
    expect(formatVehicleOptionLabel({ vehicle_type: '', vehicle_number: 'MH12ZZ0001' })).toBe(
      'MH12ZZ0001'
    );
  });

  it('filters saved vehicles by vehicle number, vehicle type, or combined label', () => {
    expect(filterVehicleOptions(sampleVehicles, '')).toHaveLength(3);
    expect(filterVehicleOptions(sampleVehicles, 'pickup').map((v) => v.id)).toEqual(['v2']);
    expect(filterVehicleOptions(sampleVehicles, 'mh-12').map((v) => v.id)).toEqual(['v1']);
    expect(filterVehicleOptions(sampleVehicles, 'Trailer | GJ').map((v) => v.id)).toEqual(['v3']);
    expect(filterVehicleOptions(sampleVehicles, 'NONEXISTENT')).toHaveLength(0);
  });
});
