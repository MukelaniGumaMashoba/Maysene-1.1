/**
 * Utility functions for managing vehicle availability
 */

export async function updateVehicleAvailability(
  vehicleIds: string[] | number[],
  available: boolean
) {
  try {
    const response = await fetch('/api/vehicles/availability', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vehicleIds, available }),
    })

    if (!response.ok) {
      throw new Error('Failed to update vehicle availability')
    }

    const result = await response.json()
    return result
  } catch (error) {
    console.error('Error updating vehicle availability:', error)
    throw error
  }
}

/**
 * Mark vehicles as unavailable (e.g. assigned to a load, manual hold)
 */
export async function markVehiclesUnavailable(vehicleIds: string[] | number[]) {
  return updateVehicleAvailability(vehicleIds, false)
}

/**
 * Mark vehicles as available (e.g. load completed/cancelled, hold released)
 */
export async function markVehiclesAvailable(vehicleIds: string[] | number[]) {
  return updateVehicleAvailability(vehicleIds, true)
}
