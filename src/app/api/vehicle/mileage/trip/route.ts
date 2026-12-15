import { NextRequest, NextResponse } from 'next/server'
import { fetchMileageAt } from '@/lib/mileage/trip-mileage'

const ROUTING_BASE_URL = process.env.NEXT_PUBLIC_ROUTING

const isValidDate = (value: string) => !Number.isNaN(Date.parse(value))

/**
 * GET /api/vehicle/mileage/trip?reg=<registration>&openingAt=<iso>&closingAt=<iso>
 *
 * Calls the maysene mileage endpoint twice: once for the opening reading
 * (trip created_at) and once for the closing reading (last status_history
 * timestamp). Each side is independent, so a 404 on one of them does not
 * fail the other.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const reg = searchParams.get('reg')?.trim()
  const openingAt = searchParams.get('openingAt')?.trim()
  const closingAt = searchParams.get('closingAt')?.trim()

  if (!ROUTING_BASE_URL) {
    return NextResponse.json(
      { ok: false, error: 'NEXT_PUBLIC_ROUTING is not configured' },
      { status: 500 }
    )
  }

  if (!reg || !openingAt) {
    return NextResponse.json(
      { ok: false, error: 'reg and openingAt are required' },
      { status: 400 }
    )
  }

  if (!isValidDate(openingAt) || (closingAt && !isValidDate(closingAt))) {
    return NextResponse.json(
      { ok: false, error: 'openingAt/closingAt must be valid ISO timestamps' },
      { status: 400 }
    )
  }

  try {
    const [opening, closing] = await Promise.all([
      fetchMileageAt(reg, new Date(openingAt).toISOString()).catch((error) => ({
        km: null,
        time: null,
        error: error instanceof Error ? error.message : 'Request failed',
      })),
      closingAt
        ? fetchMileageAt(reg, new Date(closingAt).toISOString()).catch((error) => ({
            km: null,
            time: null,
            error: error instanceof Error ? error.message : 'Request failed',
          }))
        : Promise.resolve(null),
    ])

    return NextResponse.json({ ok: true, opening, closing })
  } catch (error) {
    console.error('Error fetching trip mileage:', error)
    return NextResponse.json(
      { ok: false, error: 'Failed to fetch trip mileage' },
      { status: 500 }
    )
  }
}
