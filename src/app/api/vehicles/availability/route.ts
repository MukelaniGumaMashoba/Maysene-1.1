import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export async function PUT(request: NextRequest) {
  try {
    const { vehicleIds, available } = await request.json()

    if (!Array.isArray(vehicleIds) || vehicleIds.length === 0) {
      return NextResponse.json({ error: 'Vehicle IDs are required' }, { status: 400 })
    }

    if (typeof available !== 'boolean') {
      return NextResponse.json({ error: 'available must be a boolean' }, { status: 400 })
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    )

    const { data, error } = await supabase
      .from('vehiclesc')
      .update({
        vehicle_available: available,
        vehicle_not_available_reason: available ? '--' : 'Manual',
      })
      .in('id', vehicleIds)
      .select('id, registration_number, vehicle_available, vehicle_not_available_reason')

    if (error) {
      console.error('Supabase error:', error)
      return NextResponse.json({ error: 'Database error' }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      updated: data?.length || 0,
      vehicles: data,
    })
  } catch (error) {
    console.error('API error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
