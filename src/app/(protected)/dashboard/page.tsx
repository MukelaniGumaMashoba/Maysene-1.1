"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { GoogleMap, useJsApiLoader } from "@react-google-maps/api";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Truck,
  Phone,
  DollarSign,
  User,
  AlertTriangle,
  Clock,
  CheckCircle,
  TrendingUp,
  Users,
  MapPin,
  FileText,
  ChartBar,
  Briefcase,
  Car,
  Building2,
  Building,
  Settings,
  PlusSquare,
  Wrench,
  User2,
  Search,
} from "lucide-react";
import { getDashboardStats } from "@/lib/stats/dashboard";
import { createClient } from "@/lib/supabase/client";
import JobAssignmentsDashboard from "@/components/jobs/jobsStat";
import RecentActivityList from "@/components/dashboard/recentActivities";
import FinancialsPanel from "@/components/financials/FinancialsPanel";
import { SlidingNumber } from "@/components/ui/sliding-number";
import CardDemo from "@/components/userAvatar";
import Link from "next/link";
import DetailCard from "@/components/ui/detail-card";
import { onCreate } from "@/hooks/use-auth";
import { useGlobalContext } from "@/context/global-context/context";
import { ProgressWithWaypoints } from '@/components/ui/progress-with-waypoints'
import { Progress } from '@/components/ui/progress'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { FuelGaugesView } from "@/components/fuelGauge/FuelGaugesView";
// import FuelCanBusDisplay from "@/components/FuelCanBusDisplay";
import DriverPerformanceDashboard from "@/components/dashboard/DriverPerformanceDashboard";
import TestRouteMap from "@/components/map/test-route-map";
import { DateTimePicker } from "@/components/ui/datetime-picker";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line, Area, AreaChart } from 'recharts';

// Cache vehicle registrations across ETA polls to avoid a Supabase query every minute
const vehicleRegistrationCache = new Map<string, string>()

// Trip Time Info Component with ETA
function TripTimeInfo({ trip, gpsData }: any) {
  const [eta, setEta] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function fetchEta() {
      const tripId = trip.id || trip.trip_id;
      if (!tripId) return;
      
      setLoading(true);
      try {
        const assignments = trip.vehicleassignments || trip.vehicle_assignments || [];
        if (!assignments.length) {
          setLoading(false);
          return;
        }
        
        const assignment = assignments[0];
        let vehicleInfo: any = null;
        
        // Prefer the registration already carried on the trip assignment; fall back
        // to a one-time lookup that is cached instead of querying on every poll.
        const directReg =
          assignment.vehicle?.registration_number ||
          assignment.vehicle?.registration;
        
        if (directReg) {
          vehicleInfo = { registration_number: directReg };
        } else if (assignment.vehicle?.id) {
          const cacheKey = String(assignment.vehicle.id);
          const cached = vehicleRegistrationCache.get(cacheKey);
          if (cached) {
            vehicleInfo = { registration_number: cached };
          } else {
            const supabase = createClient();
            const { data } = await supabase
              .from('vehiclesc')
              .select('registration_number')
              .eq('id', assignment.vehicle.id)
              .single();
            const vehicle = data as any;
            vehicleInfo = vehicle;
            if (vehicle?.registration_number) {
              vehicleRegistrationCache.set(cacheKey, vehicle.registration_number);
            }
          }
        }
        
        if (!vehicleInfo?.registration_number) {
          setLoading(false);
          return;
        }
        
        const vehicles = gpsData || [];
        const trackingVehicle = vehicles.find((v: any) => {
          const reg = v.registration || v.plate || '';
          return reg.toLowerCase() === vehicleInfo.registration_number.toLowerCase();
        });
        
        if (!trackingVehicle?.latitude || !trackingVehicle?.longitude) {
          setLoading(false);
          return;
        }
        
        const dropoffLocations = trip.dropoff_locations || trip.dropofflocations || [];
        const destination = dropoffLocations[0]?.location || dropoffLocations[0]?.address || trip.destination;
        
        if (!destination) {
          setLoading(false);
          return;
        }
        
        // Use Google Maps Distance Matrix
        if (typeof google !== 'undefined' && google.maps) {
          const service = new google.maps.DistanceMatrixService();
          service.getDistanceMatrix(
            {
              origins: [{ lat: parseFloat(trackingVehicle.latitude), lng: parseFloat(trackingVehicle.longitude) }],
              destinations: [destination],
              travelMode: google.maps.TravelMode.DRIVING,
              unitSystem: google.maps.UnitSystem.METRIC,
            },
            (response, status) => {
              if (cancelled) return;
              if (status === 'OK' && response?.rows?.[0]?.elements?.[0]?.duration) {
                const element = response.rows[0].elements[0];
                const etaDate = new Date(Date.now() + element.duration.value * 1000);
                setEta({
                  eta: etaDate.toISOString(),
                  distance: element.distance.value,
                  duration: Math.round(element.duration.value / 60),
                });
              }
              setLoading(false);
            }
          );
        } else {
          setLoading(false);
        }
      } catch (error) {
        console.error('Error calculating ETA:', error);
        setEta(null);
        setLoading(false);
      }
    }
    
    fetchEta();
    const interval = setInterval(fetchEta, 60000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [trip.id, trip.trip_id, gpsData]);

  const pickupTime = trip.pickup_locations?.[0]?.scheduled_time || trip.pickuplocations?.[0]?.scheduled_time;
  const dropoffTime = trip.dropoff_locations?.[0]?.scheduled_time || trip.dropofflocations?.[0]?.scheduled_time;

  if (!pickupTime && !dropoffTime && !eta) return null;

  return (
    <div className="flex mb-2 gap-2">
      {/* Schedule Section (70%) */}
      {(pickupTime || dropoffTime) && (
        <div className="bg-blue-50 rounded p-1.5 border border-blue-200 flex-1 min-w-0" style={{ flexBasis: '70%' }}>
          <div className="flex items-center gap-1 mb-1">
            <Clock className="w-2.5 h-2.5 text-blue-600" />
            <span className="text-xs font-medium text-blue-800">Schedule</span>
          </div>
          <div className="space-y-1">
            {pickupTime && (
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-1">
                  <div className="w-1.5 h-1.5 bg-green-500 rounded-full"></div>
                  <span className="font-medium text-slate-700">Pickup</span>
                </div>
                <span className="font-semibold text-slate-900">
                  {new Date(pickupTime).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} {new Date(pickupTime).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            )}
            {dropoffTime && (
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-1">
                  <div className="w-1.5 h-1.5 bg-red-500 rounded-full"></div>
                  <span className="font-medium text-slate-700">Drop-off</span>
                </div>
                <span className="font-semibold text-slate-900">
                  {new Date(dropoffTime).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} {new Date(dropoffTime).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
      {/* ETA Section (30%) */}
      {loading && !eta && (
        <div className="bg-gray-50 rounded p-1.5 border border-gray-200 flex items-center justify-center" style={{ flexBasis: '30%', minWidth: 0 }}>
          <span className="text-xs text-gray-500">Calculating ETA...</span>
        </div>
      )}
      {eta && (
        <div className="bg-green-50 rounded p-1.5 border border-green-200 flex flex-col justify-between" style={{ flexBasis: '30%', minWidth: 0 }}>
          <div>
            <div className="flex items-center gap-1 mb-1">
              <Clock className="w-2.5 h-2.5 text-green-600" />
              <span className="text-xs font-medium text-green-800">ETA</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">Arrival</span>
              <span className="font-semibold text-green-900">
                {new Date(eta.eta).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} {new Date(eta.eta).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          </div>
          {eta.distance && (
            <div className="flex items-center justify-between text-xs mt-1">
              <span className="text-slate-600">Distance</span>
              <span className="font-medium text-slate-900">{(eta.distance / 1000).toFixed(1)} km</span>
            </div>
          )}
          {eta.duration && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600">Time</span>
              <span className="font-medium text-slate-900">{eta.duration} min</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}



// Driver Card Component with fetched driver info
function DriverCard({ trip, userRole, handleViewMap, setCurrentTripForNote, setNoteText, setNoteOpen, setAvailableDrivers, setCurrentTripForChange, setChangeDriverOpen, gpsData, setRefreshTrigger }: any) {
  const [driverInfo, setDriverInfo] = useState<any>(null)
  const [vehicleInfo, setVehicleInfo] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [vehicleLocation, setVehicleLocation] = useState<any>(null)
  const [isFlashing, setIsFlashing] = useState(false)

  // Check for unauthorized stops and trigger flash animation
  useEffect(() => {
    if (trip.unauthorized_stops_count > 0) {
      setIsFlashing(true)
      const timer = setTimeout(() => setIsFlashing(false), 3000) // Flash for 3 seconds
      return () => clearTimeout(timer)
    }
  }, [trip.unauthorized_stops_count])

  useEffect(() => {
    async function fetchAssignmentInfo() {
      const assignments = trip.vehicleassignments || trip.vehicle_assignments || []
      if (!assignments.length) return

      setLoading(true)
      try {
        const supabase = createClient()
        const assignment = assignments[0]
        
        let driverToFetch = assignment.drivers?.[0]
        if (trip.status?.toLowerCase() === 'handover' && assignment.drivers?.[1]) {
          driverToFetch = assignment.drivers[1]
        }
        
        if (driverToFetch?.id) {
          const { data: driver } = await supabase
            .from('drivers')
            .select('*')
            .eq('id', driverToFetch.id)
            .single()
          setDriverInfo(driver)
        }
        
        if (assignment.vehicle?.id) {
          const { data: vehicle } = await supabase
            .from('vehiclesc')
            .select('*')
            .eq('id', assignment.vehicle.id)
            .single()
          setVehicleInfo(vehicle)

          if (vehicle && gpsData.length > 0) {
            const reg = vehicle.registration_number?.toLowerCase() || ''
            const matched = gpsData.find((v: any) => {
              const gpsReg = (v.registration || v.plate || '').toLowerCase()
              return gpsReg && reg && gpsReg === reg
            })
            if (matched) {
              setVehicleLocation(matched)
            }
          }
        }
      } catch (err) {
        console.error('Error fetching assignment info:', err)
      }
      setLoading(false)
    }

    fetchAssignmentInfo()
  }, [trip.vehicleassignments, trip.vehicle_assignments, gpsData])

  const driverName = [driverInfo?.first_name, driverInfo?.surname].filter(Boolean).join(' ') || 'Unassigned'
  const initials = driverName === 'Unassigned'
    ? 'DR'
    : driverName.split(' ').filter(Boolean).map((s: string) => s[0]?.toUpperCase() ?? '').join('').slice(0, 2) || 'DR'

  if (loading) {
    return (
      <div className="w-[30%] bg-white rounded-lg border border-slate-200 shadow-sm p-3 animate-pulse">
        <div className="flex items-center gap-2 mb-2">
          <div className="w-8 h-8 rounded-lg bg-slate-200"></div>
          <div className="flex-1">
            <div className="h-3 bg-slate-200 rounded w-3/4 mb-1"></div>
            <div className="h-2 bg-slate-200 rounded w-1/2"></div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={cn(
      "w-[30%] bg-white rounded-lg border shadow-sm hover:shadow-md transition-all duration-200 p-3",
      trip.unauthorized_stops_count > 0 && !['delivered', 'offloading'].includes(trip.status?.toLowerCase())
        ? isFlashing 
          ? "unauthorized-stop-alert" 
          : "border-red-300 bg-red-25"
        : "border-slate-200"
    )}>
      <div className="flex items-center gap-2 mb-2">
        <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-xs font-medium text-slate-700">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-slate-900 truncate">{driverName}</div>
          <div className="text-xs text-slate-500">{driverInfo ? driverInfo.phone_number : 'No driver assigned'}</div>
        </div>
      </div>
      
      {/* Unauthorized Stop Alert */}
      {trip.unauthorized_stops_count > 0 && trip.status?.toLowerCase() !== 'delivered' && (
        <div className="mb-2 p-2 bg-gradient-to-r from-red-50 to-red-100 rounded border-l-2 border-red-400">
          <div className="flex items-center gap-1 mb-1">
            <AlertTriangle className="w-3 h-3 text-red-600 animate-pulse" />
            <span className="text-xs font-medium text-red-700 uppercase">Unauthorized Stop Alert</span>
          </div>
          <div className="text-xs text-red-800 font-medium">
            {trip.unauthorized_stops_count} unauthorized stop{trip.unauthorized_stops_count > 1 ? 's' : ''} detected
          </div>
        </div>
      )}

      <div className="mb-2 p-2 bg-slate-50 rounded border-l-2 border-slate-400">
        <div className="flex items-center gap-1 mb-1">
          <div className="w-1.5 h-1.5 bg-slate-500 rounded-full"></div>
          <span className="text-xs font-medium text-slate-600 uppercase">Note</span>
        </div>
        <div className="text-xs text-slate-900">{trip.status_notes || 'No notes added'}</div>
      </div>
      
      <div className="mb-2 bg-slate-50 rounded p-2">
        <div className="flex items-center gap-1 mb-1">
          <div className="w-1.5 h-1.5 bg-slate-500 rounded-full"></div>
          <span className="text-xs font-medium text-slate-600 uppercase">Vehicle</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-900 truncate">
            {vehicleInfo?.registration_number || vehicleLocation?.plate || 'Not assigned'}
          </span>
          <span className={cn(
            "px-2 py-1 rounded-full text-xs font-semibold uppercase tracking-wide",
            driverInfo?.available ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
          )}>
            {driverInfo?.available ? 'Available' : 'Unavailable'}
          </span>
        </div>
        {vehicleLocation && (
          <div className="mt-1 text-xs text-slate-500">
            Speed: {vehicleLocation.speed} km/h
          </div>
        )}
      </div>

      {/* Fuel Can Bus Display */}
      {/* {vehicleInfo?.registration_number && (
        // <div className="mb-2">
        //   <FuelCanBusDisplay vehiclePlate={vehicleInfo.registration_number} />
        // </div>
      )} */}

      <div className="grid grid-cols-2 gap-1">
        <Button 
          size="sm" 
          variant="outline" 
          className="h-7 text-xs border-slate-200 hover:border-slate-300 hover:bg-slate-50"
          onClick={() => {
            if (!vehicleLocation) {
              alert('No GPS data available for this vehicle');
              return;
            }
            handleViewMap(driverName, { ...trip, vehicleLocation });
          }}
        >
          <MapPin className="w-3 h-3" />Track
        </Button>
        <Button 
          size="sm" 
          variant="outline" 
          className="h-7 text-xs border-slate-200 hover:border-slate-300 hover:bg-slate-50"
          onClick={() => {
            setCurrentTripForNote(trip);
            setNoteText(trip.status_notes || '');
            setNoteOpen(true);
          }}
        >
          <FileText className="w-3 h-3" />Note
        </Button>
        <Button 
          size="sm" 
          variant="outline" 
          className="h-7 text-xs border-slate-200 hover:border-slate-300 hover:bg-slate-50"
          onClick={async () => {
            const supabase = createClient();
            const { data: drivers } = await supabase.from('drivers').select('*').neq("deleted", true);
            setAvailableDrivers(drivers || []);
            setCurrentTripForChange(trip);
            setChangeDriverOpen(true);
          }}
        >
          <User className="w-3 h-3" />Change
        </Button>
        <Button 
          size="sm" 
          variant="destructive" 
          className="h-7 text-xs"
          onClick={async () => {
            if (!confirm('Are you sure you want to cancel this trip?')) return;
            try {
              const supabase = createClient();
              const { error } = await supabase.from('trips').update({ status: 'cancelled' }).eq('id', trip.id);
              if (error) throw error;
              alert('Trip cancelled');
              setRefreshTrigger(prev => prev + 1);
            } catch (err) {
              console.error('Failed to cancel trip:', err);
              alert('Failed to cancel trip');
            }
          }}
        >
          <X className="w-3 h-3" />Cancel
        </Button>
      </div>
    </div>
  )
}

// Enhanced routing components with proper waypoints
function RoutingSection({ userRole, handleViewMap, setCurrentTripForNote, setNoteText, setNoteOpen, setAvailableDrivers, setCurrentTripForChange, setChangeDriverOpen, refreshTrigger, setRefreshTrigger, setPickupTimeOpen, setDropoffTimeOpen, setCurrentTripForTime, setTimeType, setSelectedTime, currentUnauthorizedTrip, setCurrentUnauthorizedTrip, setUnauthorizedStopModalOpen, loadingPhotos, setLoadingPhotos, setCurrentTripPhotos, setPhotosModalOpen, gpsData }: any) {
  const [trips, setTrips] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')

  useEffect(() => {
    async function fetchTrips() {
      try {
        const supabase = createClient()
        const { data, error } = await supabase.from('trips').select('*')
        if (error) throw error
        setTrips(data || [])
        
        // Check for most recent unauthorized stop
        const recentUnauthorized = (data || [])
          .filter(trip => trip.unauthorized_stops_count > 0)
          .sort((a, b) => new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime())[0]
        
        if (recentUnauthorized && !currentUnauthorizedTrip) {
          setCurrentUnauthorizedTrip(recentUnauthorized)
          // Removed automatic modal opening
        }
      } catch (err) {
        console.error('Error fetching trips:', err)
        setTrips([])
      } finally {
        setLoading(false)
      }
    }
    
    fetchTrips()
    
    // Real-time subscription
    const supabase = createClient()
    const channel = supabase
      .channel('trips-changes')
      .on('postgres_changes', 
        { event: '*', schema: 'public', table: 'trips' },
        () => fetchTrips()
      )
      .subscribe()
    
    return () => {
      supabase.removeChannel(channel)
    }
  }, [refreshTrigger])

  // Sort trips to put unauthorized stops at the top
  const tripsList = trips
    .filter(trip => !['delivered', 'end-trip-after-offloading', 'cancelled'].includes(trip.status?.toLowerCase()))
    .filter(trip => {
      if (!searchTerm.trim()) return true;
      const term = searchTerm.toLowerCase();
      
      // Search by driver name
      const assignments = trip.vehicleassignments || trip.vehicle_assignments || [];
      for (const a of assignments) {
        for (const d of (a.drivers || [])) {
          const driverName = [d.first_name, d.surname, d.name].filter(Boolean).join(' ').toLowerCase();
          if (driverName.includes(term)) return true;
        }
        // Search by vehicle plate
        const vehicleName = (a.vehicle?.name || '').toLowerCase();
        if (vehicleName.includes(term)) return true;
      }
      
      // Search by client name
      const clientDetails = typeof trip.clientdetails === 'string' ? (() => { try { return JSON.parse(trip.clientdetails); } catch { return null; } })() : trip.clientdetails;
      const clientName = (clientDetails?.name || '').toLowerCase();
      if (clientName.includes(term)) return true;
      
      // Search by trip ID
      const tripId = (trip.trip_id || '').toLowerCase();
      if (tripId.includes(term)) return true;
      
      return false;
    })
    .sort((a, b) => {
      // First sort by unauthorized stops (descending)
      const aUnauthorized = a.unauthorized_stops_count || 0
      const bUnauthorized = b.unauthorized_stops_count || 0
      if (aUnauthorized !== bUnauthorized) {
        return bUnauthorized - aUnauthorized
      }
      // Then by creation date (newest first)
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    })

  const STATUS_OPTIONS = [
    { label: "Pending", value: "pending" },
    { label: "Accept", value: "accepted" },
    { label: "Reject", value: "rejected" },
    { label: "Arrived at Loading", value: "arrived-at-loading" },
    { label: "Staging Area", value: "staging-area" },
    { label: "Loading", value: "loading" },
    { label: "On Trip", value: "on-trip" },
    { label: "Completed", value: "completed" },
    { label: "Cancelled", value: "cancelled" },
    { label: "Stopped", value: "stopped" },
    { label: "Offloading", value: "offloading" },
    { label: "Weighing In/Out", value: "weighing" },
    { label: "Delivered", value: "delivered" },
  ]

  // Main workflow statuses for progress tracking
  const WORKFLOW_STATUSES = [
    { label: "Pending", value: "pending" },
    { label: "Accept", value: "accepted" },
    { label: "Arrived at Loading", value: "arrived-at-loading" },
    { label: "Staging Area", value: "staging-area" },
    { label: "Loading", value: "loading" },
    { label: "On Trip", value: "on-trip" },
    { label: "Offloading", value: "offloading" },
    { label: "End Trip After Offloading", value: "end-trip-after-offloading" },
  ]

  const getWaypointsWithStops = (trip: any) => {
    const currentStatusIndex = WORKFLOW_STATUSES.findIndex(s => s.value === trip.status?.toLowerCase())
    const baseWaypoints = WORKFLOW_STATUSES.map((status, index) => ({
      position: (index / (WORKFLOW_STATUSES.length - 1)) * 100,
      label: status.label,
      completed: currentStatusIndex > index,
      current: currentStatusIndex === index,
      isStop: false
    }))

    // Insert stops between Loading (index 4) and On Trip (index 5)
    const stops = trip.selected_stop_points || trip.selectedstoppoints || []
    if (stops.length > 0) {
      const loadingPos = baseWaypoints[4].position
      const onTripPos = baseWaypoints[5].position
      const stopSpacing = (onTripPos - loadingPos) / (stops.length + 1)
      
      const stopWaypoints = stops.map((stopId: any, index: number) => ({
        position: loadingPos + (stopSpacing * (index + 1)),
        label: `Stop ${index + 1}`,
        completed: currentStatusIndex > 4,
        current: false,
        isStop: true,
        stopId
      }))
      
      // Adjust positions of waypoints after Loading
      const adjustedWaypoints = [...baseWaypoints]
      for (let i = 5; i < adjustedWaypoints.length; i++) {
        adjustedWaypoints[i].position = onTripPos + ((i - 5) / (WORKFLOW_STATUSES.length - 6)) * (100 - onTripPos)
      }
      
      return [...adjustedWaypoints.slice(0, 5), ...stopWaypoints, ...adjustedWaypoints.slice(5)]
    }
    
    return baseWaypoints
  }



  const getTripProgress = (status: string) => {
    const statusIndex = WORKFLOW_STATUSES.findIndex(s => s.value === status?.toLowerCase())
    if (statusIndex === -1) return 0
    return ((statusIndex + 1) / WORKFLOW_STATUSES.length) * 100
  }

  if (loading) {
    return <div className="text-center py-8">Loading trips...</div>
  }

  if (tripsList.length === 0 && !searchTerm) {
    return (
      <div className="space-y-4">
        <div className="text-center py-8 text-muted-foreground">
          No trips available in database
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Search Bar */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input
          type="text"
          placeholder="Search by driver, vehicle, or client..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 rounded-lg bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent placeholder:text-slate-400"
        />
        {searchTerm && (
          <button
            onClick={() => setSearchTerm('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {searchTerm && tripsList.length === 0 && (
        <div className="text-center py-8 text-muted-foreground">
          No trips match &quot;{searchTerm}&quot;
        </div>
      )}

      {tripsList.map((trip: any) => {
        const waypoints = getWaypointsWithStops(trip)
        const progress = getTripProgress(trip.status)

        const clientDetails = typeof trip.clientdetails === 'string' ? JSON.parse(trip.clientdetails) : trip.clientdetails
        const title = clientDetails?.name || trip.selectedClient || trip.clientDetails?.name || `Trip ${trip.trip_id || trip.id}`
        const isOffCourse = false // Simplified for demo
        const hasUnauthorizedStops = trip.unauthorized_stops_count > 0

        return (
          <div key={trip.id || trip.trip_id} className="flex gap-4">
            {/* Driver Card - 30% */}
            <DriverCard 
              trip={trip} 
              userRole={userRole}
              handleViewMap={handleViewMap}
              setCurrentTripForNote={setCurrentTripForNote}
              setNoteText={setNoteText}
              setNoteOpen={setNoteOpen}
              setAvailableDrivers={setAvailableDrivers}
              setCurrentTripForChange={setCurrentTripForChange}
              setChangeDriverOpen={setChangeDriverOpen}
              gpsData={gpsData}
              setRefreshTrigger={setRefreshTrigger}
            />

            {/* Trip Card - 70% */}
            <div className={cn(
              "w-[70%] bg-white rounded-lg border shadow-sm hover:shadow-md transition-all duration-200",
              trip.unauthorized_stops_count > 0 && !['delivered', 'offloading'].includes(trip.status?.toLowerCase())
                ? "border-red-300 bg-red-25"
                : "border-slate-200"
            )}>
              {/* Alert Banner */}
              {(isOffCourse || (trip.unauthorized_stops_count > 0 && trip.status?.toLowerCase() !== 'delivered')) && (
                <div className="bg-gradient-to-r from-white via-red-50 to-red-100 text-red-800 p-2 rounded-t-lg border-b border-red-200">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-3 h-3 animate-pulse text-red-600" />
                    <span className="text-xs font-medium">
                      {trip.unauthorized_stops_count > 0 
                        ? `Unauthorized Stop Alert - ${trip.unauthorized_stops_count} stop${trip.unauthorized_stops_count > 1 ? 's' : ''} detected`
                        : 'Trip Off-Course - Immediate Attention Required'
                      }
                    </span>
                  </div>
                </div>
              )}

              <div className="p-3">
                {/* Header Section */}
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <div className="w-8 h-8 bg-slate-100 rounded-lg flex items-center justify-center">
                        <Truck className="w-4 h-4 text-slate-600" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-slate-900 text-sm truncate">{title}</h3>
                        <p className="text-xs text-slate-500">Trip #{trip.trip_id || trip.id}</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className={cn(
                      "px-2 py-1 rounded-full text-xs font-semibold uppercase tracking-wide",
                      ['delivered', 'offloading'].includes(trip.status?.toLowerCase()) ? 'bg-emerald-100 text-emerald-700' :
                      trip.status?.toLowerCase() === 'on-trip' ? 'bg-blue-100 text-blue-700' :
                      ['pending', 'accepted'].includes(trip.status?.toLowerCase()) ? 'bg-amber-100 text-amber-700' :
                      ['rejected', 'cancelled', 'stopped'].includes(trip.status?.toLowerCase()) ? 'bg-red-100 text-red-700' :
                      'bg-slate-100 text-slate-700'
                    )}>
                      {trip.status || 'Unknown'}
                    </span>
                  </div>
                </div>

                {/* Route Information */}
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <div className="bg-slate-50 rounded p-2">
                    <div className="flex items-center gap-1 mb-1">
                      <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full"></div>
                      <span className="text-xs font-medium text-slate-600 uppercase">Pickup</span>
                    </div>
                    <p className="text-xs font-medium text-slate-900 truncate">{trip.origin || 'Not specified'}</p>
                  </div>
                  <div className="bg-slate-50 rounded p-2">
                    <div className="flex items-center gap-1 mb-1">
                      <div className="w-1.5 h-1.5 bg-red-500 rounded-full"></div>
                      <span className="text-xs font-medium text-slate-600 uppercase">Drop-off</span>
                    </div>
                    <p className="text-xs font-medium text-slate-900 truncate">{trip.destination || 'Not specified'}</p>
                  </div>
                </div>

                {/* Time Information */}
                <TripTimeInfo trip={trip} gpsData={gpsData} />

                {/* Enhanced Timeline */}
                <div className="mb-2">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-semibold text-slate-700">Trip Progress</h4>
                    <span className="text-xs text-slate-500">{Math.round(progress)}% Complete</span>
                  </div>
                  <div className="relative">
                    <div className="flex justify-between items-center">
                      {waypoints.map((waypoint, index) => (
                        <div key={index} className="flex flex-col items-center relative z-10 group">
                          <div className={cn(
                            "w-6 h-6 rounded-full border-2 flex items-center justify-center text-xs font-bold transition-all duration-300",
                            waypoint.isStop ? "bg-orange-500 border-orange-500 text-white" :
                            waypoint.current ? "bg-blue-500 border-blue-500 text-white" :
                            waypoint.completed ? "bg-emerald-500 border-emerald-500 text-white" :
                            "bg-white border-slate-300 text-slate-400"
                          )}>
                            {waypoint.isStop ? (
                              <MapPin className="w-3 h-3" />
                            ) : waypoint.completed ? (
                              <CheckCircle className="w-3 h-3" />
                            ) : waypoint.current ? (
                              <div className="w-1.5 h-1.5 bg-white rounded-full animate-pulse" />
                            ) : (
                              index + 1
                            )}
                          </div>
                          <span className={cn(
                            "text-xs mt-1 text-center max-w-12 leading-tight",
                            waypoint.isStop ? "text-orange-600 font-medium" :
                            waypoint.current ? "text-blue-600 font-semibold" :
                            waypoint.completed ? "text-emerald-600 font-medium" :
                            "text-slate-400"
                          )}>
                            {waypoint.label.split(' ')[0]}
                          </span>
                          {waypoint.isStop && (
                            <div className="absolute bottom-full mb-1 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-20">
                              Stop ID: {waypoint.stopId}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="absolute top-3 left-3 right-3 h-0.5 bg-slate-200 -z-0">
                      <div 
                        className="h-full bg-gradient-to-r from-emerald-500 to-blue-500 transition-all duration-500 ease-out"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Cargo Information */}
                {trip.cargo && (
                  <div className="bg-slate-50 rounded p-2 mb-2">
                    <div className="flex items-center gap-1 mb-1">
                      <div className="w-1.5 h-1.5 bg-slate-500 rounded-full"></div>
                      <span className="text-xs font-medium text-slate-600 uppercase">Cargo</span>
                    </div>
                    <p className="text-xs font-medium text-slate-900">
                      {trip.cargo}{trip.cargo_weight && ` (${trip.cargo_weight})`}
                    </p>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap gap-1">
                  <Button 
                    size="sm" 
                    variant="outline" 
                    className="h-7 text-xs"
                    onClick={() => {
                      setCurrentTripForTime(trip);
                      setTimeType('pickup');
                      const pickupLocs = trip.pickup_locations || trip.pickuplocations || [];
                      setSelectedTime(pickupLocs[0]?.scheduled_time || '');
                      setPickupTimeOpen(true);
                    }}
                  >
                    <Clock className="w-3 h-3 mr-1" />
                    {(trip.pickup_locations?.[0]?.scheduled_time || trip.pickuplocations?.[0]?.scheduled_time) ? 'Update Pickup' : 'Set Pickup'}
                  </Button>
                  <Button 
                    size="sm" 
                    variant="outline" 
                    className="h-7 text-xs"
                    onClick={() => {
                      setCurrentTripForTime(trip);
                      setTimeType('dropoff');
                      const dropoffLocs = trip.dropoff_locations || trip.dropofflocations || [];
                      setSelectedTime(dropoffLocs[0]?.scheduled_time || '');
                      setDropoffTimeOpen(true);
                    }}
                  >
                    <Clock className="w-3 h-3 mr-1" />
                    {(trip.dropoff_locations?.[0]?.scheduled_time || trip.dropofflocations?.[0]?.scheduled_time) ? 'Update Drop-off' : 'Set Drop-off'}
                  </Button>
                  {trip.status?.toLowerCase() === 'offloading' && (
                    <Button
                      size="sm"
                      className="bg-emerald-600 hover:bg-emerald-700 text-white h-7 text-xs"
                      onClick={async () => {
                        try {
                          const supabase = createClient();
                          const { error } = await supabase
                            .from('trips')
                            .update({ status: 'end-trip-after-offloading' })
                            .eq('id', trip.id);
                          if (error) throw error;
                          setRefreshTrigger((prev: number) => prev + 1);
                        } catch (err) {
                          console.error('Failed to end trip:', err);
                          alert('Failed to end trip');
                        }
                      }}
                    >
                      <CheckCircle className="w-3 h-3 mr-1" />
                      End Trip
                    </Button>
                  )}
                  <Button 
                    size="sm" 
                    className="bg-blue-600 hover:bg-blue-700 text-white h-7 text-xs ml-auto"
                    onClick={async () => {
                      setLoadingPhotos(true);
                      try {
                        const supabase = createClient();
                        const tripId = trip.id || trip.trip_id;
                        
                        // Fetch photos from both folders
                        const { data: beforePhotos } = await supabase.storage
                          .from('trip-photos')
                          .list(`${tripId}/loadBefore`);
                        
                        const { data: duringPhotos } = await supabase.storage
                          .from('trip-photos')
                          .list(`${tripId}/loadDuring`);
                        
                        // Get Supabase URL and construct direct URLs
                        const supabaseUrl = supabase.supabaseUrl;
                        
                        const beforeUrls = beforePhotos?.filter(item => item.name && !item.name.endsWith('/'))
                          .map(photo => ({
                            url: `${supabaseUrl}/storage/v1/object/public/trip-photos/${tripId}/loadBefore/${photo.name}`,
                            name: photo.name
                          })) || [];
                        
                        const duringUrls = duringPhotos?.filter(item => item.name && !item.name.endsWith('/'))
                          .map(photo => ({
                            url: `${supabaseUrl}/storage/v1/object/public/trip-photos/${tripId}/loadDuring/${photo.name}`,
                            name: photo.name
                          })) || [];
                        
                        console.log('Generated URLs:', { beforeUrls, duringUrls });
                        
                        setCurrentTripPhotos({ 
                          tripId, 
                          before: beforeUrls, 
                          during: duringUrls 
                        });
                        setPhotosModalOpen(true);
                      } catch (err) {
                        console.error('Failed to load photos:', err);
                        alert('Failed to load photos');
                      } finally {
                        setLoadingPhotos(false);
                      }
                    }}
                    disabled={loadingPhotos}
                  >
                    <FileText className="w-3 h-3 mr-1" />
                    {loadingPhotos ? 'Loading...' : 'View Loading Pictures'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}


// update the driver availability
const updateDriverAvailability = async (driverId: string | number, availability: boolean) => {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('drivers')
    .update({ available: availability })
    .eq('id', driverId);
  if (error) throw error;
  return data;
}

const updateVehicleAvailability = async (vehicleId: string | number, availability: boolean) => {
  const supabase = createClient() as any;
  const { data, error } = await supabase
    .from('vehiclesc')
    .update({
      vehicle_available: availability,
      vehicle_not_available_reason: availability ? '--' : 'Manual',
    })
    .eq('id', vehicleId);
  if (error) throw error;
  return data;
}

export default function Dashboard() {
  const { isLoaded } = useJsApiLoader({
    googleMapsApiKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_TOKEN || '',
  });
  const [mapEta, setMapEta] = useState<{ duration: string; distance: string } | null>(null);
  const [activeTab, setActiveTab] = useState<string>("routing");
  const [auditData, setAuditData] = useState<any[]>([]);
  const [auditLoading, setAuditLoading] = useState(true);
  const [userRole, setUserRole] = useState<string>("");
  const [mapOpen, setMapOpen] = useState(false);
  const [mapData, setMapData] = useState<any>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [currentTripForNote, setCurrentTripForNote] = useState<any>(null);
  const [noteText, setNoteText] = useState('');
  const [changeDriverOpen, setChangeDriverOpen] = useState(false);
  const [currentTripForChange, setCurrentTripForChange] = useState<any>(null);
  const [availableDrivers, setAvailableDrivers] = useState<any[]>([]);
  const [allVehicles, setAllVehicles] = useState<any[]>([]);
  const [driverSearchTerm, setDriverSearchTerm] = useState('');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [pickupTimeOpen, setPickupTimeOpen] = useState(false);
  const [dropoffTimeOpen, setDropoffTimeOpen] = useState(false);
  const [currentTripForTime, setCurrentTripForTime] = useState<any>(null);
  const [timeType, setTimeType] = useState<'pickup' | 'dropoff'>('pickup');
  const [selectedTime, setSelectedTime] = useState('');
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [selectedTrip, setSelectedTrip] = useState(null);
  const [tripDetailsOpen, setTripDetailsOpen] = useState(false);
  const [unauthorizedStopModalOpen, setUnauthorizedStopModalOpen] = useState(false);
  const [currentUnauthorizedTrip, setCurrentUnauthorizedTrip] = useState<any>(null);
  const [unauthorizedStopNote, setUnauthorizedStopNote] = useState('');
  const [photosModalOpen, setPhotosModalOpen] = useState(false);
  const [currentTripPhotos, setCurrentTripPhotos] = useState<any>(null);
  const [vehicleAvailability, setVehicleAvailability] = useState<any[]>([]);
  const [driverAvailability, setDriverAvailability] = useState<any[]>([]);
  const [availabilityRefresh, setAvailabilityRefresh] = useState(0);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [gpsData, setGpsData] = useState<any[]>([]);

  // Fetch GPS data once on mount
  useEffect(() => {
    async function fetchGps() {
      try {
        const response = await fetch('/api/vehicle/maysene');
        const result = await response.json();
        setGpsData(Array.isArray(result) ? result : (result.data || []));
      } catch (error) {
        console.error('Error fetching GPS data:', error);
      }
    }
    fetchGps();
  }, []);

  // Get user role from cookies
  useEffect(() => {
    const getCookie = (name: string) => {
      const value = `; ${document.cookie}`;
      const parts = value.split(`; ${name}=`);
      if (parts.length === 2) return parts.pop()?.split(";").shift();
      return null;
    };
    const role = decodeURIComponent(getCookie("role") || "");
    setUserRole(role);
  }, []);

  const handleViewMap = async (driverName: string, trip?: any) => {
    const vl = trip?.vehicleLocation;
    if (vl && vl.latitude && vl.longitude) {
      const vehicleData = {
        ...vl,
        trip,
        routeCoordinates: trip.routeCoords,
        stopPoints: trip.stopPoints,
        driverDetails: {
          fullName: driverName,
          plate: vl.registration || vl.plate,
          speed: vl.speed,
          mileage: vl.odometer_km || vl.mileage,
          address: vl.address,
          geozone: vl.geozone,
          company: vl.company,
          lastUpdate: vl.gps_time || vl.loc_time
        }
      };
      setMapData(vehicleData);
      setMapOpen(true);
      setMapEta(null);

      // Calculate ETA using Google Distance Matrix
      const destination = trip?.destination || trip?.dropoff_locations?.[0]?.location || trip?.dropofflocations?.[0]?.address;
      if (destination && isLoaded) {
        const service = new google.maps.DistanceMatrixService();
        service.getDistanceMatrix(
          {
            origins: [{ lat: parseFloat(vl.latitude), lng: parseFloat(vl.longitude) }],
            destinations: [destination],
            travelMode: google.maps.TravelMode.DRIVING,
            unitSystem: google.maps.UnitSystem.METRIC,
          },
          (response, status) => {
            if (status === 'OK' && response?.rows?.[0]?.elements?.[0]?.duration) {
              const element = response.rows[0].elements[0];
              setMapEta({
                duration: element.duration.text,
                distance: element.distance.text,
              });
            }
          }
        );
      }
    } else {
      alert(`No location data available for driver: ${driverName}`);
    }
  };

  useEffect(() => {
    async function fetchAuditData() {
      try {
        const supabase = createClient()
        const { data: auditTrips, error } = await supabase
          .from('audit')
          .select('*')
          .ilike('status', 'delivered')
        if (error) throw error
        
        const formattedData = (auditTrips || []).map(trip => {
          const clientDetails = typeof trip.clientdetails === 'string' ? JSON.parse(trip.clientdetails) : trip.clientdetails
          return {
            id: trip.id,
            client: clientDetails?.name || 'Unknown Client',
            commodity: trip.cargo || 'N/A',
            rate: trip.rate || 'N/A',
            pickup: trip.origin || 'N/A',
            dropOff: trip.destination || 'N/A',
            status: trip.status || 'Unknown'
          }
        })
        setAuditData(formattedData)
      } catch (err) {
        console.error('Error fetching audit data:', err)
      } finally {
        setAuditLoading(false)
      }
    }
    
    if (activeTab === 'audit') {
      fetchAuditData()
    }
  }, [activeTab])

  useEffect(() => {
    if (activeTab !== 'availability') return;
    const supabase = createClient();
    supabase.from('vehiclesc').select('id, registration_number, make, model, vehicle_type, vehicle_available, vehicle_not_available_reason, status').then(({ data }) => setVehicleAvailability(data || []));
    supabase.from('drivers').select('id, first_name, surname, license_number, license_expiry_date, available, status, cell_number').then(({ data }) => setDriverAvailability(data || []));
  }, [activeTab, availabilityRefresh]);

  return (
    <>
      <div className="flex-1 space-y-4 p-4 pt-6">
        {/* Top Tabs Navigation */}
        <div className="flex items-center justify-between">
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v)}
            className="w-full"
          >
            <TabsList className="flex w-fit items-center rounded-full bg-white/80 dark:bg-slate-800 p-1.5 shadow-lg ring-1 ring-slate-200 dark:ring-slate-700">
              <TabsTrigger
                value="routing"
                className="px-4 py-2 text-sm font-medium rounded-full data-[state=active]:bg-primary data-[state=active]:text-white hover:brightness-95"
              >
                Routing
              </TabsTrigger>
              <TabsTrigger
                value="availability"
                className="px-4 py-2 text-sm font-medium rounded-full data-[state=active]:bg-primary data-[state=active]:text-white hover:brightness-95"
              >
                Availability
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {/* Conditionally render the main views */}
        {activeTab === "routing" && (
          <div className="space-y-4">
            <div className="mb-4 flex justify-between items-center">
              <div>
                <h2 className="text-3xl font-bold tracking-tight">Trip Routing</h2>
                <p className="text-muted-foreground">Monitor all trips with progress tracking and waypoints</p>
              </div>

            </div>
            <RoutingSection 
              userRole={userRole}
              handleViewMap={handleViewMap}
              setCurrentTripForNote={setCurrentTripForNote}
              setNoteText={setNoteText}
              setNoteOpen={setNoteOpen}
              setAvailableDrivers={setAvailableDrivers}
              setCurrentTripForChange={setCurrentTripForChange}
              setChangeDriverOpen={setChangeDriverOpen}
              refreshTrigger={refreshTrigger}
              setRefreshTrigger={setRefreshTrigger}
              setPickupTimeOpen={setPickupTimeOpen}
              setDropoffTimeOpen={setDropoffTimeOpen}
              setCurrentTripForTime={setCurrentTripForTime}
              setTimeType={setTimeType}
              setSelectedTime={setSelectedTime}
              currentUnauthorizedTrip={currentUnauthorizedTrip}
              setCurrentUnauthorizedTrip={setCurrentUnauthorizedTrip}
              setUnauthorizedStopModalOpen={setUnauthorizedStopModalOpen}
              loadingPhotos={loadingPhotos}
              setLoadingPhotos={setLoadingPhotos}
              setCurrentTripPhotos={setCurrentTripPhotos}
              setPhotosModalOpen={setPhotosModalOpen}
              gpsData={gpsData}
            />
          </div>
        )}

        {activeTab === "financials" && (
          <div className="space-y-4">
            <div className="mb-4">
              <h2 className="text-3xl font-bold tracking-tight">Financials</h2>
              <p className="text-muted-foreground">Track revenue, expenses, and financial performance</p>
            </div>
            <FinancialsPanel />
          </div>
        )}

        {activeTab === "audit" && (
          <div className="space-y-4">
            <div className="mb-4 flex justify-between items-center">
              <div>
                <h2 className="text-3xl font-bold tracking-tight">Audit</h2>
                <p className="text-muted-foreground">Transportation audit logs and history</p>
              </div>
              <Dialog.Root>
                <Dialog.Trigger asChild>
                  <Button variant="outline" className="flex items-center gap-2">
                    <FileText className="w-4 h-4" />
                    Summary
                  </Button>
                </Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay className="fixed inset-0 bg-black/50 z-50" />
                  <Dialog.Content className="fixed top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 bg-white rounded-lg shadow-lg w-full max-w-4xl max-h-[90vh] overflow-y-auto z-50">
                    <div className="p-6">
                      <div className="flex items-center justify-between mb-6">
                        <Dialog.Title className="text-2xl font-bold">Audit Summary</Dialog.Title>
                        <Dialog.Close asChild>
                          <Button variant="ghost" size="sm">
                            <X className="h-4 w-4" />
                          </Button>
                        </Dialog.Close>
                      </div>
                      
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                        <Card>
                          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Total Trips</CardTitle>
                            <Truck className="h-4 w-4 text-muted-foreground" />
                          </CardHeader>
                          <CardContent>
                            <div className="text-2xl font-bold">{auditData.length}</div>
                            <p className="text-xs text-muted-foreground">
                              {auditData.filter(r => r.status?.toLowerCase() === 'delivered').length} delivered
                            </p>
                          </CardContent>
                        </Card>

                        <Card>
                          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Total Revenue</CardTitle>
                            <DollarSign className="h-4 w-4 text-muted-foreground" />
                          </CardHeader>
                          <CardContent>
                            <div className="text-2xl font-bold">
                              R{auditData.reduce((sum, record) => {
                                const rate = parseFloat(record.rate?.toString().replace(/[^0-9.-]/g, '') || '0')
                                return sum + rate
                              }, 0).toLocaleString('en-ZA')}
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Avg: R{auditData.length > 0 ? (auditData.reduce((sum, record) => {
                                const rate = parseFloat(record.rate?.toString().replace(/[^0-9.-]/g, '') || '0')
                                return sum + rate
                              }, 0) / auditData.length).toLocaleString('en-ZA') : '0'} per trip
                            </p>
                          </CardContent>
                        </Card>

                        <Card>
                          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Clients Served</CardTitle>
                            <Users className="h-4 w-4 text-muted-foreground" />
                          </CardHeader>
                          <CardContent>
                            <div className="text-2xl font-bold">
                              {new Set(auditData.map(r => r.client)).size}
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Unique clients
                            </p>
                          </CardContent>
                        </Card>

                        <Card>
                          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Completion Rate</CardTitle>
                            <CheckCircle className="h-4 w-4 text-muted-foreground" />
                          </CardHeader>
                          <CardContent>
                            <div className="text-2xl font-bold">
                              {auditData.length > 0 ? Math.round((auditData.filter(r => r.status?.toLowerCase() === 'delivered').length / auditData.length) * 100) : 0}%
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Delivered trips
                            </p>
                          </CardContent>
                        </Card>
                      </div>

                      <div className="space-y-4">
                        <h3 className="text-lg font-semibold">Top Clients by Revenue</h3>
                        <div className="space-y-2">
                          {Object.entries(
                            auditData.reduce((acc, record) => {
                              const client = record.client
                              const rate = parseFloat(record.rate?.toString().replace(/[^0-9.-]/g, '') || '0')
                              acc[client] = (acc[client] || 0) + rate
                              return acc
                            }, {})
                          )
                          .sort(([,a], [,b]) => b - a)
                          .slice(0, 5)
                          .map(([client, revenue]) => (
                            <div key={client} className="flex justify-between items-center p-3 bg-gray-50 rounded">
                              <span className="font-medium">{client}</span>
                              <span className="text-green-600 font-semibold">R{revenue.toLocaleString('en-ZA')}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            </div>
            <Card className="rounded-2xl shadow-md">
              <CardHeader>
                <CardTitle className="text-lg font-semibold">Audit Table</CardTitle>
                <CardDescription>Transportation audit logs and history</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-blue-100">
                        <TableHead>Client</TableHead>
                        <TableHead>Cargo</TableHead>
                        <TableHead>Rate</TableHead>
                        <TableHead>Pickup Point</TableHead>
                        <TableHead>Drop Off Point</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {auditLoading ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center py-8">
                            Loading audit data...
                          </TableCell>
                        </TableRow>
                      ) : auditData.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center py-8 text-gray-500">
                            No trips found
                          </TableCell>
                        </TableRow>
                      ) : auditData.map((row) => (
                        <TableRow 
                          key={row.id} 
                          className="hover:bg-muted/50 cursor-pointer" 
                          onClick={async () => {
                            try {
                              const supabase = createClient()
                              const { data: tripData, error } = await supabase
                                .from('audit')
                                .select('*')
                                .eq('id', row.id)
                                .single()
                              
                              if (error) throw error
                              setSelectedTrip(tripData)
                              setTripDetailsOpen(true)
                            } catch (error) {
                              console.error('Error fetching trip details:', error)
                            }
                          }}
                        >
                          <TableCell className="font-medium">{row.client}</TableCell>
                          <TableCell>{row.commodity}</TableCell>
                          <TableCell>{row.rate}</TableCell>
                          <TableCell className="max-w-32 truncate" title={row.pickup}>{row.pickup}</TableCell>
                          <TableCell className="max-w-32 truncate" title={row.dropOff}>{row.dropOff}</TableCell>
                          <TableCell>
                            <span className={cn(
                              "px-3 py-1 rounded-full text-xs font-medium",
                              row.status?.toLowerCase() === "delivered" || row.status?.toLowerCase() === "complete" ? "bg-green-100 text-green-800" :
                              row.status?.toLowerCase() === "on trip" || row.status?.toLowerCase() === "in transit" ? "bg-blue-100 text-blue-800" :
                              row.status?.toLowerCase() === "pending" ? "bg-yellow-100 text-yellow-800" :
                              "bg-gray-100 text-gray-800"
                            )}>
                              {row.status}
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === "availability" && (
          <div className="space-y-4">
            <div className="mb-4">
              <h2 className="text-3xl font-bold tracking-tight">Fleet Metrics</h2>
              <p className="text-muted-foreground">Vehicle and driver availability overview</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Card className="bg-gradient-to-br from-emerald-500 to-emerald-700 text-white border-0">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-emerald-100">Available Vehicles</CardTitle>
                  <Truck className="h-5 w-5 text-emerald-200" />
                </CardHeader>
                <CardContent>
                  <div className="text-4xl font-bold"><SlidingNumber from={0} to={vehicleAvailability.filter(v => v.vehicle_available !== false).length} duration={1.5} className="text-white" digitHeight={40} /></div>
                  <p className="text-xs text-emerald-200 mt-1">Ready for dispatch</p>
                </CardContent>
              </Card>
              <Card className="bg-gradient-to-br from-blue-500 to-blue-700 text-white border-0">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-blue-100">Drivers Available</CardTitle>
                  <Users className="h-5 w-5 text-blue-200" />
                </CardHeader>
                <CardContent>
                  <div className="text-4xl font-bold"><SlidingNumber from={0} to={driverAvailability.filter(d => d.available !== false).length} duration={1.5} className="text-white" digitHeight={40} /></div>
                  <p className="text-xs text-blue-200 mt-1">Ready for dispatch</p>
                </CardContent>
              </Card>
              <Card className="bg-gradient-to-br from-amber-500 to-orange-600 text-white border-0">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-amber-100">Drivers on Trip</CardTitle>
                  <MapPin className="h-5 w-5 text-amber-200" />
                </CardHeader>
                <CardContent>
                  <div className="text-4xl font-bold"><SlidingNumber from={0} to={driverAvailability.filter(d => d.available === false).length} duration={1.5} className="text-white" digitHeight={40} /></div>
                  <p className="text-xs text-amber-200 mt-1">Currently dispatched</p>
                </CardContent>
              </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Vehicle Availability</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="overflow-auto max-h-[400px]">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Vehicle ID</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Reason</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {vehicleAvailability.map((vehicle) => (
                          <TableRow key={vehicle.id}>
                            <TableCell className="font-medium">{vehicle.registration_number || vehicle.vehicle_number || "-"}</TableCell>
                            <TableCell>{vehicle.vehicle_type || vehicle.type || "-"}</TableCell>
                            <TableCell className="text-sm text-muted-foreground">{vehicle.vehicle_not_available_reason || "-"}</TableCell>
                            <TableCell>
                              <span className={cn(
                                "px-2 py-1 rounded-full text-xs font-medium",
                                vehicle.vehicle_available !== false ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"
                              )}>
                                {vehicle.vehicle_available !== false ? "Available" : "Unavailable"}
                              </span>
                            </TableCell>
                            <TableCell>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={async () => {
                                  try {
                                    await updateVehicleAvailability(vehicle.id, vehicle.vehicle_available === false);
                                    setAvailabilityRefresh((n) => n + 1);
                                  } catch (err) {
                                    console.error('Failed to update vehicle availability:', err);
                                    alert('Failed to update vehicle availability');
                                  }
                                }}
                              >
                                {vehicle.vehicle_available !== false ? "Make Unavailable" : "Make Available"}
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                        {vehicleAvailability.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={4} className="text-center text-muted-foreground py-4">No vehicles found</TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Driver Status</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="overflow-auto max-h-[400px]">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Driver Name</TableHead>
                          <TableHead>Phone</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {driverAvailability.map((driver) => (
                          <TableRow key={driver.id}>
                            <TableCell className="font-medium">{driver.first_name} {driver.surname}</TableCell>
                            <TableCell>{driver.cell_number || "-"}</TableCell>
                            <TableCell>
                              <span className={cn(
                                "px-2 py-1 rounded-full text-xs font-medium",
                                driver.available === true ? "bg-green-100 text-green-800" :
                                driver.available === false ? "bg-blue-100 text-blue-800" :
                                "bg-slate-100 text-slate-700"
                              )}>
                                {driver.available === true ? "Available" : driver.available === false ? "On Trip" : "Not set"}
                              </span>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-2">
                                {driver.available !== true && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={async () => {
                                      try {
                                        await updateDriverAvailability(driver.id, true);
                                        setAvailabilityRefresh((n) => n + 1);
                                      } catch (err) {
                                        console.error('Failed to mark driver available:', err);
                                        alert('Failed to update driver availability');
                                      }
                                    }}
                                  >
                                    Mark available
                                  </Button>
                                )}
                                {driver.available !== false && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={async () => {
                                      try {
                                        await updateDriverAvailability(driver.id, false);
                                        setAvailabilityRefresh((n) => n + 1);
                                      } catch (err) {
                                        console.error('Failed to mark driver on trip:', err);
                                        alert('Failed to update driver availability');
                                      }
                                    }}
                                  >
                                    Mark on trip
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                        {driverAvailability.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={4} className="text-center text-muted-foreground py-4">No drivers found</TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </div>

      {/* Change Driver Modal */}
      {changeDriverOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-lg w-full max-w-md">
            <div className="flex items-center justify-between p-4 border-b">
              <h3 className="text-lg font-semibold">Change Driver</h3>
              <Button variant="ghost" size="sm" onClick={() => {
                setChangeDriverOpen(false);
                setDriverSearchTerm('');
              }}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="p-4">
              <div className="mb-4">
                <p className="text-sm text-gray-600 mb-2">Current Trip: {currentTripForChange?.trip_id || currentTripForChange?.id}</p>
                <p className="text-sm text-gray-600 mb-2">Select a new driver:</p>
                <input
                  type="text"
                  placeholder="Search by surname..."
                  value={driverSearchTerm}
                  onChange={(e) => setDriverSearchTerm(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="max-h-64 overflow-y-auto space-y-2">
                {availableDrivers
                  .filter(driver => 
                    driver.surname?.toLowerCase().includes(driverSearchTerm.toLowerCase()) ||
                    driver.first_name?.toLowerCase().includes(driverSearchTerm.toLowerCase())
                  )
                  .map((driver) => (
                  <div
                    key={driver.id}
                    className="flex items-center justify-between p-3 border rounded-lg hover:bg-gray-50 cursor-pointer"
                    onClick={async () => {
                      if (!confirm(`Assign ${driver.first_name} ${driver.surname} to this trip?`)) return;
                      try {
                        const supabase = createClient();
                        const currentAssignments = currentTripForChange.vehicleassignments || currentTripForChange.vehicle_assignments || [];
                        const updatedAssignments = currentAssignments.map(assignment => ({
                          ...assignment,
                          drivers: [{ id: driver.id, name: `${driver.first_name} ${driver.surname}`, surname: driver.surname, first_name: driver.first_name }]
                        }));
                        
                        const { error } = await supabase
                          .from('trips')
                          .update({ 
                            vehicleassignments: updatedAssignments,
                            vehicle_assignments: updatedAssignments 
                          })
                          .eq('id', currentTripForChange.id);
                        
                        if (error) throw error;
                        alert('Driver changed successfully');
                        setChangeDriverOpen(false);
                        setRefreshTrigger(prev => prev + 1);
                      } catch (err) {
                        console.error('Failed to change driver:', err);
                        alert('Failed to change driver');
                      }
                    }}
                  >
                    <div>
                      <div className="font-medium">{driver.first_name} {driver.surname}</div>
                      <div className="text-sm text-gray-500">{driver.phone_number}</div>
                    </div>
                    <div className={`px-2 py-1 rounded-full text-xs font-medium ${
                      driver.available ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                    }`}>
                      {driver.available ? 'Available' : 'Busy'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Note Modal */}
      {noteOpen && currentTripForNote && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-lg w-full max-w-md">
            <div className="flex items-center justify-between p-4 border-b">
              <h3 className="text-lg font-semibold">Trip Note</h3>
              <Button variant="ghost" size="sm" onClick={() => {
                setNoteOpen(false);
                setCurrentTripForNote(null);
              }}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <p className="text-sm text-gray-600 mb-2">Trip: {currentTripForNote.trip_id || currentTripForNote.id}</p>
                <textarea
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Enter note..."
                  rows={4}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </div>
              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={() => {
                  setNoteOpen(false);
                  setCurrentTripForNote(null);
                }}>
                  Cancel
                </Button>
                <Button onClick={async () => {
                  try {
                    const supabase = createClient();
                    const { error } = await supabase
                      .from('trips')
                      .update({ status_notes: noteText })
                      .eq('id', currentTripForNote.id);
                    if (error) throw error;
                    alert('Note saved');
                    setNoteOpen(false);
                    setCurrentTripForNote(null);
                    setRefreshTrigger(prev => prev + 1);
                  } catch (err) {
                    console.error('Failed to save note:', err);
                    alert('Failed to save note');
                  }
                }}>
                  Save Note
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Time Setting Modal */}
      {(pickupTimeOpen || dropoffTimeOpen) && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-lg w-full max-w-md">
            <div className="flex items-center justify-between p-4 border-b">
              <h3 className="text-lg font-semibold">
                Set {timeType === 'pickup' ? 'Pickup' : 'Drop-off'} Time
              </h3>
              <Button 
                variant="ghost" 
                size="sm" 
                onClick={() => {
                  setPickupTimeOpen(false);
                  setDropoffTimeOpen(false);
                  setSelectedTime('');
                }}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <p className="text-sm text-gray-600 mb-2">
                  Trip: {currentTripForTime?.trip_id || currentTripForTime?.id}
                </p>
                <p className="text-sm text-gray-600 mb-4">
                  Select {timeType === 'pickup' ? 'pickup' : 'drop-off'} date and time:
                </p>
                <DateTimePicker
                  key={`${currentTripForTime?.id}-${timeType}`}
                  value={selectedTime}
                  onChange={setSelectedTime}
                  placeholder={`Select ${timeType} time`}
                />
              </div>
              <div className="flex gap-2 justify-end">
                <Button 
                  variant="outline" 
                  onClick={() => {
                    setPickupTimeOpen(false);
                    setDropoffTimeOpen(false);
                    setSelectedTime('');
                  }}
                >
                  Cancel
                </Button>
                {selectedTime && (
                  <Button 
                    variant="destructive" 
                    onClick={async () => {
                      try {
                        const supabase = createClient();
                        const field = timeType === 'pickup' ? 'pickup_locations' : 'dropoff_locations';
                        const locations = currentTripForTime[field] || currentTripForTime[field.replace('_', '')] || [];
                        
                        const updatedLocations = locations.length > 0 
                          ? locations.map((loc, index) => index === 0 ? { ...loc, scheduled_time: null } : loc)
                          : [];
                        
                        const { error } = await supabase
                          .from('trips')
                          .update({ [field]: updatedLocations })
                          .eq('id', currentTripForTime.id);
                        
                        if (error) throw error;
                        
                        alert(`${timeType === 'pickup' ? 'Pickup' : 'Drop-off'} time removed successfully`);
                        setPickupTimeOpen(false);
                        setDropoffTimeOpen(false);
                        setSelectedTime('');
                        setRefreshTrigger(prev => prev + 1);
                      } catch (err) {
                        console.error(`Failed to remove ${timeType} time:`, err);
                        alert(`Failed to remove ${timeType} time`);
                      }
                    }}
                  >
                    Remove
                  </Button>
                )}
                <Button 
                  onClick={async () => {
                    if (!selectedTime) {
                      alert('Please select a time');
                      return;
                    }
                    try {
                      const supabase = createClient();
                      const field = timeType === 'pickup' ? 'pickup_locations' : 'dropoff_locations';
                      const locations = currentTripForTime[field] || currentTripForTime[field.replace('_', '')] || [];
                      
                      const updatedLocations = locations.length > 0 
                        ? locations.map((loc, index) => index === 0 ? { ...loc, scheduled_time: selectedTime } : loc)
                        : [{ scheduled_time: selectedTime }];
                      
                      const { error } = await supabase
                        .from('trips')
                        .update({ [field]: updatedLocations })
                        .eq('id', currentTripForTime.id);
                      
                      if (error) throw error;
                      
                      alert(`${timeType === 'pickup' ? 'Pickup' : 'Drop-off'} time set successfully`);
                      setPickupTimeOpen(false);
                      setDropoffTimeOpen(false);
                      setSelectedTime('');
                      setRefreshTrigger(prev => prev + 1);
                    } catch (err) {
                      console.error(`Failed to set ${timeType} time:`, err);
                      alert(`Failed to set ${timeType} time`);
                    }
                  }}
                >
                  Save Time
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Map Modal */}
      {mapOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-lg w-full max-w-7xl h-full max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between p-4 border-b flex-shrink-0">
              <h3 className="text-lg font-semibold">Driver Location</h3>
              <Button variant="ghost" size="sm" onClick={() => setMapOpen(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex flex-col lg:flex-row gap-4 p-4 flex-1 min-h-0">
              <div className="w-full lg:w-80 bg-gray-50 p-4 rounded-lg flex-shrink-0 max-h-64 lg:max-h-none overflow-y-auto">
                <h4 className="font-semibold mb-3">Driver Information</h4>
                {mapData?.driverDetails && (
                  <div className="space-y-3 text-sm">
                    <div className="bg-blue-50 p-3 rounded-lg">
                      <div className="font-medium text-blue-900">{mapData.driverDetails.fullName}</div>
                      <div className="text-blue-700 text-xs">Vehicle: {mapData.driverDetails.plate}</div>
                    </div>
                    <div className="space-y-2">
                      <div className="flex justify-between">
                        <span className="text-gray-600">Speed:</span>
                        <span className="font-medium">{mapData.driverDetails.speed} km/h</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Mileage:</span>
                        <span className="font-medium">{parseFloat(mapData.driverDetails.mileage || 0).toLocaleString()} km</span>
                      </div>
                      {mapEta && (
                        <>
                          <div className="flex justify-between">
                            <span className="text-gray-600">ETA:</span>
                            <span className="font-medium text-green-700">{mapEta.duration}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-600">Distance:</span>
                            <span className="font-medium">{mapEta.distance}</span>
                          </div>
                        </>
                      )}
                      <div className="text-xs text-gray-500">
                        <div className="font-medium mb-1">Destination:</div>
                        <div>{mapData.trip?.destination || 'N/A'}</div>
                      </div>
                      <div className="text-xs text-gray-500">
                        <div className="font-medium mb-1">Last Update:</div>
                        <div>{new Date(mapData.driverDetails.lastUpdate).toLocaleString()}</div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <div className="flex-1 min-h-0">
                <div className="w-full h-full min-h-[400px] rounded border">
                  {isLoaded ? (
                  <GoogleMap
                    mapContainerStyle={{ width: '100%', height: '100%', minHeight: '400px' }}
                    center={{ lat: parseFloat(mapData.latitude), lng: parseFloat(mapData.longitude) }}
                    zoom={15}
                    onLoad={(map) => {
                      const pos = new google.maps.LatLng(parseFloat(mapData.latitude), parseFloat(mapData.longitude));

                      // Vehicle marker
                      const vehicleMarker = new google.maps.Marker({
                        position: pos,
                        map,
                        icon: {
                          path: google.maps.SymbolPath.CIRCLE,
                          scale: 12,
                          fillColor: '#3b82f6',
                          fillOpacity: 1,
                          strokeColor: '#ffffff',
                          strokeWeight: 3,
                        },
                        label: { text: '🚛', fontSize: '16px' },
                      });

                      // Destination marker
                      const dest = mapData.trip?.destination;
                      if (dest) {
                        const geocoder = new google.maps.Geocoder();
                        geocoder.geocode({ address: dest }, (results, status) => {
                          if (status === 'OK' && results?.[0]) {
                            new google.maps.Marker({
                              position: results[0].geometry.location,
                              map,
                              icon: {
                                path: google.maps.SymbolPath.CIRCLE,
                                scale: 10,
                                fillColor: '#ef4444',
                                fillOpacity: 1,
                                strokeColor: '#ffffff',
                                strokeWeight: 2,
                              },
                              label: { text: '📍', fontSize: '16px' },
                            });
                          }
                        });
                      }

                      // Route polyline
                      if (mapData.routeCoordinates?.length) {
                        const path = mapData.routeCoordinates.map((c: number[]) => new google.maps.LatLng(c[1], c[0]));
                        new google.maps.Polyline({ path, geodesic: true, strokeColor: '#ef4444', strokeOpacity: 0.8, strokeWeight: 6, map });

                        new google.maps.Marker({ position: path[0], map, icon: { url: 'https://maps.google.com/mapfiles/ms/icons/green-dot.png' } });
                        new google.maps.Marker({ position: path[path.length - 1], map, icon: { url: 'https://maps.google.com/mapfiles/ms/icons/red-dot.png' } });

                        // Stop points
                        mapData.stopPoints?.forEach((sp: any, i: number) => {
                          if (sp.polygon?.length > 2) {
                            new google.maps.Polygon({
                              paths: sp.polygon.map((c: number[]) => new google.maps.LatLng(c[1], c[0])),
                              fillColor: '#fbbf24', fillOpacity: 0.3,
                              strokeColor: '#f59e0b', strokeWeight: 2, map,
                            });
                          }
                          const spMarker = new google.maps.Marker({
                            position: new google.maps.LatLng(sp.coordinates[1], sp.coordinates[0]),
                            map,
                            icon: { url: 'https://maps.google.com/mapfiles/ms/icons/yellow-dot.png' },
                          });
                          const infoWindow = new google.maps.InfoWindow({ content: `<div class="p-2"><strong>Stop Point ${i + 1}</strong><br/>${sp.name}</div>` });
                          spMarker.addListener('click', () => infoWindow.open({ anchor: spMarker, map }));
                        });

                        const bounds = new google.maps.LatLngBounds();
                        bounds.extend(pos);
                        path.forEach((p: google.maps.LatLng) => bounds.extend(p));
                        mapData.stopPoints?.forEach((sp: any) => {
                          bounds.extend(new google.maps.LatLng(sp.coordinates[1], sp.coordinates[0]));
                          sp.polygon?.forEach((c: number[]) => bounds.extend(new google.maps.LatLng(c[1], c[0])));
                        });
                        map.fitBounds(bounds, 50);
                      }

                      // Driver info popup
                      if (mapData.driverDetails) {
                        const infoWindow = new google.maps.InfoWindow({
                          content: `<div style="padding:12px"><div style="font-weight:bold;color:#1e40af;margin-bottom:8px">${mapData.driverDetails.fullName}</div><div style="font-size:13px;line-height:1.6"><div><b>Vehicle:</b> ${mapData.driverDetails.plate}</div><div><b>Speed:</b> ${mapData.driverDetails.speed} km/h</div><div><b>Company:</b> ${mapData.driverDetails.company || 'N/A'}</div><div style="color:#6b7280;margin-top:8px;font-size:11px">Updated: ${new Date(mapData.driverDetails.lastUpdate).toLocaleTimeString()}</div></div></div>`
                        });
                        infoWindow.open({ anchor: vehicleMarker, map });
                      }
                    }}
                  />
                  ) : (
                    <div className="flex items-center justify-center h-[400px] text-gray-500">Loading map...</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Trip Details Modal */}
      {tripDetailsOpen && selectedTrip && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-lg w-full max-w-6xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-4 border-b flex-shrink-0">
              <h3 className="text-lg font-semibold">Trip Summary - {selectedTrip.trip_id}</h3>
              <Button variant="ghost" size="sm" onClick={() => {
                setTripDetailsOpen(false)
                setSelectedTrip(null)
              }}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="p-6 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium">Trip Details</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600">Order #:</span>
                      <span className="font-medium">{selectedTrip.ordernumber || 'N/A'}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600">Status:</span>
                      <Badge variant={selectedTrip.status === 'delivered' ? 'default' : 'secondary'}>
                        {selectedTrip.status}
                      </Badge>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600">Distance:</span>
                      <span className="font-medium">{selectedTrip.actual_distance?.toFixed(1) || 'N/A'} km</span>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium">Financial</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600">Rate:</span>
                      <span className="font-medium text-green-600">
                        {selectedTrip.rate ? `R${parseFloat(selectedTrip.rate).toLocaleString('en-ZA')}` : 'N/A'}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600">Total Cost:</span>
                      <span className="font-medium text-green-600">
                        R{selectedTrip.actual_total_cost?.toLocaleString('en-ZA', { minimumFractionDigits: 2 }) || 'N/A'}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600">Fuel Price:</span>
                      <span className="font-medium">R{selectedTrip.fuel_price_used || 'N/A'}</span>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium">Vehicle & Driver</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600">Vehicle Type:</span>
                      <span className="font-medium">{selectedTrip.vehicle_type || 'N/A'}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600">Updated:</span>
                      <span className="font-medium">
                        {selectedTrip.updated_at ? new Date(selectedTrip.updated_at).toLocaleDateString('en-ZA') : 'N/A'}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>Route Information</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <h4 className="font-medium text-sm text-gray-600">Origin</h4>
                      <p className="text-sm bg-green-50 p-2 rounded border-l-2 border-green-500">
                        {selectedTrip.origin || 'N/A'}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <h4 className="font-medium text-sm text-gray-600">Destination</h4>
                      <p className="text-sm bg-red-50 p-2 rounded border-l-2 border-red-500">
                        {selectedTrip.destination || 'N/A'}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card>
                  <CardHeader>
                    <CardTitle>Client Information</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div>
                      <span className="text-sm font-medium text-gray-600">Client:</span>
                      <p className="text-sm font-medium">{selectedTrip.selectedclient || selectedTrip.selected_client || 'N/A'}</p>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Cargo Information</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div>
                      <span className="text-sm font-medium text-gray-600">Cargo Type:</span>
                      <p className="text-sm font-medium">{selectedTrip.cargo || 'N/A'}</p>
                    </div>
                    <div>
                      <span className="text-sm font-medium text-gray-600">Weight:</span>
                      <p className="text-sm font-medium">{selectedTrip.cargo_weight || selectedTrip.cargoweight || 'N/A'}</p>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {selectedTrip.notes && (
                <Card>
                  <CardHeader>
                    <CardTitle>Trip Notes</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm bg-blue-50 p-3 rounded">{selectedTrip.notes}</p>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Unauthorized Stop Note Modal */}
      {unauthorizedStopModalOpen && currentUnauthorizedTrip && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-lg w-full max-w-md">
            <div className="flex items-center justify-between p-4 border-b">
              <h3 className="text-lg font-semibold text-red-800">Unauthorized Stop Detected</h3>
              <Button variant="ghost" size="sm" onClick={() => {
                setUnauthorizedStopModalOpen(false)
                setCurrentUnauthorizedTrip(null)
                setUnauthorizedStopNote('')
              }}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="p-4 space-y-4">
              <div className="bg-red-50 p-3 rounded border-l-4 border-red-500">
                <div className="flex items-center gap-2 mb-2">
                  <AlertTriangle className="w-4 h-4 text-red-600" />
                  <span className="font-medium text-red-800">Trip #{currentUnauthorizedTrip.trip_id || currentUnauthorizedTrip.id}</span>
                </div>
                <p className="text-sm text-red-700">
                  {currentUnauthorizedTrip.unauthorized_stops_count} unauthorized stop{currentUnauthorizedTrip.unauthorized_stops_count > 1 ? 's' : ''} detected
                </p>
                {(() => {
                  const routePoints = currentUnauthorizedTrip.route_points || []
                  const lastPoint = routePoints[routePoints.length - 1]
                  return lastPoint && (
                    <div className="mt-2 text-xs text-red-600">
                      <div>Last Location: {lastPoint.lat?.toFixed(6)}, {lastPoint.lng?.toFixed(6)}</div>
                      <div>Time: {new Date(lastPoint.datetime).toLocaleString()}</div>
                      <div>Speed: {lastPoint.speed} km/h</div>
                    </div>
                  )
                })()}
              </div>
              
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Add Note for Unauthorized Stop:
                </label>
                <textarea
                  value={unauthorizedStopNote}
                  onChange={(e) => setUnauthorizedStopNote(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                  rows={3}
                  placeholder="Enter details about the unauthorized stop..."
                />
              </div>
              
              <div className="flex gap-2 justify-end">
                <Button 
                  variant="outline" 
                  onClick={async () => {
                    try {
                      const supabase = createClient()
                      // Clear unauthorized stops count when dismissing
                      const { error } = await supabase
                        .from('trips')
                        .update({ unauthorized_stops_count: 0 })
                        .eq('id', currentUnauthorizedTrip.id)
                      
                      if (error) throw error
                      
                      setUnauthorizedStopModalOpen(false)
                      setCurrentUnauthorizedTrip(null)
                      setUnauthorizedStopNote('')
                      setRefreshTrigger(prev => prev + 1)
                    } catch (err) {
                      console.error('Failed to dismiss alert:', err)
                      alert('Failed to dismiss alert')
                    }
                  }}
                >
                  Dismiss
                </Button>
                <Button 
                  onClick={async () => {
                    try {
                      const supabase = createClient()
                      const noteToAdd = `[UNAUTHORIZED STOP] ${new Date().toLocaleString()}: ${unauthorizedStopNote}`
                      const existingNotes = currentUnauthorizedTrip.status_notes || ''
                      const updatedNotes = existingNotes ? `${existingNotes}\n${noteToAdd}` : noteToAdd
                      
                      // Clear unauthorized stops count when adding note
                      const { error } = await supabase
                        .from('trips')
                        .update({ 
                          status_notes: updatedNotes,
                          unauthorized_stops_count: 0
                        })
                        .eq('id', currentUnauthorizedTrip.id)
                      
                      if (error) throw error
                      
                      setUnauthorizedStopModalOpen(false)
                      setCurrentUnauthorizedTrip(null)
                      setUnauthorizedStopNote('')
                      setRefreshTrigger(prev => prev + 1)
                    } catch (err) {
                      console.error('Failed to add note:', err)
                      alert('Failed to add note')
                    }
                  }}
                >
                  Add Note
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Loading Photos Modal */}
      {photosModalOpen && currentTripPhotos && (
        <div className="fixed inset-0 bg-gray-900/80 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-6xl max-h-[90vh] overflow-hidden">
            <div className="bg-gray-50 border-b px-6 py-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-semibold text-gray-900">Loading Documentation</h2>
                  <p className="text-sm text-gray-600">Trip #{currentTripPhotos.tripId}</p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => {
                  setPhotosModalOpen(false);
                  setCurrentTripPhotos(null);
                }}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>
            
            <div className="overflow-y-auto max-h-[calc(90vh-80px)] bg-gray-50">
              {(currentTripPhotos.before.length > 0 || currentTripPhotos.during.length > 0) ? (
                <div className="grid grid-cols-1 lg:grid-cols-2">
                  <div className="p-6 border-r border-gray-200">
                    <div className="mb-4">
                      <h3 className="text-lg font-medium text-gray-900 mb-1">Before Loading</h3>
                      <p className="text-sm text-gray-500">{currentTripPhotos.before.length} photos</p>
                    </div>
                    {currentTripPhotos.before.length > 0 ? (
                      <div className="grid grid-cols-2 gap-4">
                        {currentTripPhotos.before.map((photo, index) => (
                          <div key={index} className="group cursor-pointer" onClick={() => window.open(photo.url, '_blank')}>
                            <div className="bg-white rounded-lg border border-gray-200 overflow-hidden hover:shadow-md transition-shadow">
                              <img 
                                src={photo.url} 
                                alt={`Before ${index + 1}`}
                                className="w-full h-32 object-cover"
                              />
                              <div className="p-3">
                                <p className="text-xs text-gray-600 truncate">{photo.name}</p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-8 text-gray-500">
                        <p className="text-sm">No photos available</p>
                      </div>
                    )}
                  </div>
                  
                  <div className="p-6">
                    <div className="mb-4">
                      <h3 className="text-lg font-medium text-gray-900 mb-1">During Loading</h3>
                      <p className="text-sm text-gray-500">{currentTripPhotos.during.length} photos</p>
                    </div>
                    {currentTripPhotos.during.length > 0 ? (
                      <div className="grid grid-cols-2 gap-4">
                        {currentTripPhotos.during.map((photo, index) => (
                          <div key={index} className="group cursor-pointer" onClick={() => window.open(photo.url, '_blank')}>
                            <div className="bg-white rounded-lg border border-gray-200 overflow-hidden hover:shadow-md transition-shadow">
                              <img 
                                src={photo.url} 
                                alt={`During ${index + 1}`}
                                className="w-full h-32 object-cover"
                              />
                              <div className="p-3">
                                <p className="text-xs text-gray-600 truncate">{photo.name}</p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-8 text-gray-500">
                        <p className="text-sm">No photos available</p>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="text-center py-16">
                  <div className="text-gray-400 mb-4">
                    <FileText className="w-12 h-12 mx-auto" />
                  </div>
                  <h3 className="text-lg font-medium text-gray-900 mb-2">No Photos Available</h3>
                  <p className="text-gray-500">No loading documentation found for this trip.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}