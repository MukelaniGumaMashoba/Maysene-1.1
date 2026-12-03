"use client";

import React, {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
} from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
  DialogPortal,
  DialogOverlay,
} from "@/components/ui/dialog";
import {
  X,
  FileText,
  CheckCircle,
  AlertTriangle,
  Clock,
  TrendingUp,
  Plus,
  Route,
  MapPin,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { LocationAutocomplete } from "@/components/ui/location-autocomplete";
import { ClientLocationDropdown } from "@/components/ui/client-location-dropdown";
import { ProgressWithWaypoints } from "@/components/ui/progress-with-waypoints";
import { RouteOptimizer } from "@/components/ui/route-optimizer";
import { RouteTracker } from "@/components/ui/route-tracker";
import { RoutePreviewMap } from "@/components/ui/route-preview-map";
import { RouteConfirmationModal } from "@/components/ui/route-confirmation-modal";
import { DateTimePicker } from "@/components/ui/datetime-picker";
import { CommodityDropdown } from "@/components/ui/commodity-dropdown";
import { ClientAddressPopup } from "@/components/ui/client-address-popup";
import { Toast, useToast } from "@/components/ui/toast";
import { DriverDropdown } from "@/components/ui/driver-dropdown";
import { StopPointDropdown } from "@/components/ui/stop-point-dropdown";
import { markDriversUnavailable } from "@/lib/utils/driver-availability";
import { ClientDropdown } from "@/components/ui/client-dropdown";
import { ClientLoadingDropdown } from "@/components/ui/client-loading-dropdown";
import { ClientLoadingLocationModal } from "@/components/ui/client-loading-location-modal";
import { set } from "date-fns";
import { any, unknown } from "zod";
import {
  locationToSearchText,
  normalizeLocationInput,
} from "@/lib/utils/location";
import * as XLSX from "xlsx";

export default function LoadPlanPage() {
  console.log("LoadPlanPage component rendering");
  const supabase = createClient();
  console.log("Supabase client created:", !!supabase);
  const { toast, showToast, hideToast } = useToast();

  const parseCoords = (coords: any) => {
    if (!coords) return null;

    // Case 1: already object
    if (typeof coords === "object") {
      return {
        lat: Number(coords.lat),
        lng: Number(coords.lng),
      };
    }

    // Case 2: string "lat,lng"
    if (typeof coords === "string") {
      const [lat, lng] = coords.split(",").map(Number);

      return {
        lat,
        lng,
      };
    }

    return null;
  };

  type LoadItem = {
    id: string;
    trip_id: string;
    client: string;
    commodity: string;
    rate: string;
    startdate: string;
    enddate: string;
    status: string;
    vehicleassignments: any[];
    clientdetails?: { name?: string } | null;
    ordernumber?: string;
    pickuplocations?: unknown;
    dropofflocations?: unknown;
    [key: string]: any;
  };

  type Vehicle = {
    id: string | number;
    registration_number?: string;
    make?: string;
    model?: string;
    sub_model?: string;
    vehicle_type?: string;
    [key: string]: any;
  };

  const [loads, setLoads] = useState<LoadItem[]>([
    {
      id: "test-1",
      trip_id: "TEST-123",
      client: "Test Client",
      commodity: "Test Cargo",
      rate: "1000",
      startdate: "2025-01-15",
      enddate: "2025-01-16",
      status: "pending",
      vehicleassignments: [],
    },
  ]);
  const [clients, setClients] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [costCenters, setCostCenters] = useState<any[]>([]);
  const [availableDrivers, setAvailableDrivers] = useState<any[]>([]);
  const [vehicleTrackingData, setVehicleTrackingData] = useState<any[]>([]);
  const [trailer, setTrailer] = useState<any[]>([]);

  // Create Load form state
  const [client, setClient] = useState("");
  const [selectedClient, setSelectedClient] = useState<any>(null);
  const [manualClientName, setManualClientName] = useState("");
  const [showAddressPopup, setShowAddressPopup] = useState(false);
  const [commodity, setCommodity] = useState("");
  const [costCenter, setCostCenter] = useState("");
  const [rate, setRate] = useState("");
  // const [orderNumber, setOrderNumber] = useState(
  //   `ORD-${Math.floor(Math.random() * 100000)
  //     .toString()
  //     .padStart(5, "0")}`
  // );
  const [orderNumber, setOrderNumber] = useState("");
  const [comment, setComment] = useState("");
  // Address & ETA section
  const [etaPickup, setEtaPickup] = useState("");
  const [loadingLocation, setLoadingLocation] = useState<any>(null);
  const [etaDropoff, setEtaDropoff] = useState("");
  const [dropOffPoint, setDropOffPoint] = useState<any>(null);
  const [showSecondSection, setShowSecondSection] = useState(false);
  const secondRef = useRef<HTMLDivElement | null>(null);
  const [optimizedRoute, setOptimizedRoute] = useState<any>(null);
  const [showRouteModal, setShowRouteModal] = useState(false);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [routeEtaDistance, setRouteEtaDistance] = useState<{
    duration: string;
    distance: string;
    eta: string;
    totalDurationWithBreaks: string;
  } | null>(null);

  type DriverAssignment = {
    id: string;
    name: string;
    first_name?: string;
    surname?: string;
  };

  const normalizeLocationValue = useCallback((value: unknown): string => {
    return locationToSearchText(value);
  }, []);

  // Loading and drop-off values should be plain address strings
  const normalizedLoadingLocation = useMemo(
    () => normalizeLocationValue(loadingLocation),
    [loadingLocation, normalizeLocationValue],
  );

  const normalizedDropOffPoint = useMemo(
    () => normalizeLocationValue(dropOffPoint),
    [dropOffPoint, normalizeLocationValue],
  );

  const normalizedLoadingLocationData = useMemo(
    () => normalizeLocationInput(loadingLocation),
    [loadingLocation],
  );

  const normalizedDropOffPointData = useMemo(
    () => normalizeLocationInput(dropOffPoint),
    [dropOffPoint],
  );

  // const normalizedLoadingLocation = useMemo(
  //   () => normalizeLocationValue(loadingLocation),
  //   [loadingLocation, normalizeLocationValue],
  // );

  // const normalizedDropOffPoint = useMemo(
  //   () => normalizeLocationValue(dropOffPoint),
  //   [dropOffPoint, normalizeLocationValue],
  // );

  // const createZoneFromPoint = (
  //   point: { lat: number; lng: number },
  //   radiusMeters = 200
  // ) => {
  //   const steps = 16;
  //   const coords: number[][] = [];

  //   for (let i = 0; i < steps; i++) {
  //     const angle = (i / steps) * (2 * Math.PI);

  //     const dx = (radiusMeters / 111320) * Math.cos(angle);
  //     const dy =
  //       (radiusMeters / (111320 * Math.cos(point.lat * Math.PI / 180))) *
  //       Math.sin(angle);

  //     coords.push([
  //       point.lng + dx,
  //       point.lat + dy
  //     ]);
  //   }

  //   // close polygon
  //   coords.push(coords[0]);

  //   return coords;
  // };
  //   const loadingZone = {
  //   name: "Loading Site",
  //   coordinates: createZoneFromPoint(normalizedLoadingLocation)
  // };

  // const dropoffZone = {
  //   name: "Drop-off Site",
  //   coordinates: createZoneFromPoint(normalizedDropOffPoint)
  // };

  // Driver assignments state
  const [driverAssignments, setDriverAssignments] = useState<
    DriverAssignment[]
  >([{ id: "", name: "", first_name: "", surname: "" }]);
  const [selectedVehicleId, setSelectedVehicleId] = useState("");
  const [selectedTrailerId, setSelectedTrailerId] = useState("");
  const [selectedVehicleType, setSelectedVehicleType] = useState("");
  const [selectedDriverLocation, setSelectedDriverLocation] =
    useState<any>(null);
  const normalizedDriverLocation = selectedDriverLocation
    ? {
        lat: Number((selectedDriverLocation as any).latitude),
        lng: Number((selectedDriverLocation as any).longitude),
        name: `${(selectedDriverLocation as any).driver.first_name} ${(selectedDriverLocation as any).driver.surname}`,
      }
    : null;

  // Cost calculation state
  const [selectedVehicle, setSelectedVehicle] = useState("");
  const [fuelPricePerLiter, setFuelPricePerLiter] = useState("21.55");
  const [estimatedDistance, setEstimatedDistance] = useState(0);
  const [estimatedDuration, setEstimatedDuration] = useState("");
  const [approximateFuelCost, setApproximateFuelCost] = useState(0);
  const [approximatedCPK, setApproximatedCPK] = useState(0);
  const [approximatedVehicleCost, setApproximatedVehicleCost] = useState(0);
  const [approximatedDriverCost, setApproximatedDriverCost] = useState(0);
  const [totalVehicleCost, setTotalVehicleCost] = useState(0);
  const [tripType, setTripType] = useState("local");
  const [stopPoints, setStopPoints] = useState<any[]>([]);
  const [availableStopPoints, setAvailableStopPoints] = useState<any[]>([]);
  const [isLoadingStopPoints, setIsLoadingStopPoints] = useState(false);
  const [tripDays, setTripDays] = useState(1);
  const [showLoadingLocationModal, setShowLoadingLocationModal] =
    useState(false);

  // Rate Card System - Variable Costs
  const RATE_CARD_SYSTEM = {
    TAUTLINER: {
      fuel_rate: 4070, // R4,070 fuel component
      base_rate: 7280, // R7,280 base rate
      ppk: 3.0, // R3.00 per km
      profit_margin: 0.111, // 11.1%
      extra_stop: 0, // No extra stop cost
    },
    "TAUT X-BRDER - BOTSWANA": {
      fuel_rate: 3500,
      base_rate: 6500,
      ppk: 2.8,
      profit_margin: 0.1,
      extra_stop: 500,
    },
    "TAUT X-BRDER - NAMIBIA": {
      fuel_rate: 3800,
      base_rate: 7000,
      ppk: 2.9,
      profit_margin: 0.1,
      extra_stop: 500,
    },
    "CITRUS LOAD (+1 DAY STANDING FPT)": {
      fuel_rate: 4070,
      base_rate: 7280,
      ppk: 3.0,
      profit_margin: 0.111,
      extra_stop: 0,
      standing_day_cost: 2000, // Extra standing day cost
    },
    "14M/15M COMBO (NEW)": {
      fuel_rate: 3200,
      base_rate: 6800,
      ppk: 2.5,
      profit_margin: 0.12,
      extra_stop: 300,
    },
    "14M/15M REEFER": {
      fuel_rate: 3500,
      base_rate: 7500,
      ppk: 2.8,
      profit_margin: 0.12,
      extra_stop: 400,
    },
    "9 METER (NEW)": {
      fuel_rate: 2800,
      base_rate: 5500,
      ppk: 2.2,
      profit_margin: 0.11,
      extra_stop: 250,
    },
    "8T JHB (NEW - EPS)": {
      fuel_rate: 2200,
      base_rate: 4800,
      ppk: 1.8,
      profit_margin: 0.1,
      extra_stop: 200,
    },
    "8T JHB (NEW) - X-BRDER - MOZ": {
      fuel_rate: 2400,
      base_rate: 5200,
      ppk: 1.9,
      profit_margin: 0.1,
      extra_stop: 300,
    },
    "8T JHB (OLD)": {
      fuel_rate: 2000,
      base_rate: 4200,
      ppk: 1.6,
      profit_margin: 0.09,
      extra_stop: 150,
    },
    "14 TON CURTAIN": {
      fuel_rate: 3400,
      base_rate: 6200,
      ppk: 2.6,
      profit_margin: 0.11,
      extra_stop: 350,
    },
    "1TON BAKKIE": {
      fuel_rate: 1200,
      base_rate: 2800,
      ppk: 1.2,
      profit_margin: 0.08,
      extra_stop: 100,
    },
  };

  const fetchTrailers = async () => {
    const { data: trailerData, error: trailerError } = await supabase
      .from("trailer")
      .select("*");
    if (trailerError) {
      console.error("Trailer error:", trailerError);
    } else {
      setTrailer(Array.isArray(trailerData) ? trailerData : []);
    }
  };

  useEffect(() => {
    fetchTrailers();
  }, []);

  // Fetch loads and reference data
  // Fetch stop points with pagination and caching
  const fetchStopPoints = async () => {
    if (availableStopPoints.length > 0) return; // Already loaded

    setIsLoadingStopPoints(true);
    try {
      const { data: stopPointsData, error: stopPointsError } = await supabase
        .from("stop_points")
        .select("*")
        .order("name")
        .limit(1000); // Limit to prevent large data loads

      if (stopPointsError) {
        console.error("Stop points error:", stopPointsError);
      } else {
        setAvailableStopPoints(stopPointsData || []);
      }
    } catch (err) {
      console.error("Error fetching stop points:", err);
    }
    setIsLoadingStopPoints(false);
  };

  const fetchData = async () => {
    console.log("Starting fetchData...");
    try {
      console.log("Fetching from Supabase...");
      const [
        { data: loadsData, error: loadsError },
        { data: clientsData, error: clientsError },
        { data: vehiclesData, error: vehiclesError },
        { data: costCentersData, error: costCentersError },
        driversResponse,
      ] = await Promise.all([
        supabase
          .from("trips")
          .select("*")
          .order("created_at", { ascending: false }),
        supabase
          .from("clients")
          .select(
            "id, name, client_id, address, contact_person, phone, pickup_locations, dropoff_locations, commodity, IsLoading, coordinates, coords",
          )
          .eq("status", "Active"),
        supabase
          .from("vehiclesc")
          .select("*")
          .or("vehicle_available.is.null,vehicle_available.eq.true"),
        supabase.from("cost_centers").select("*"),
        fetch("/api/maysene-drivers"),
      ]);

      console.log("Supabase errors:", {
        loadsError,
        clientsError,
        vehiclesError,
        costCentersError,
      });

      const driversResult = await driversResponse.json();
      const driversData = driversResult.drivers || [];

      const formattedDrivers = (driversData || []).map((driver: any) => ({
        id: driver.id,
        name: `${driver.first_name} ${driver.surname}`.trim(),
        first_name: driver.first_name || "",
        surname: driver.surname || "",
        available: driver.available,
      }));

      setDrivers(formattedDrivers);
      setAvailableDrivers(formattedDrivers);

      // Helper function to parse JSON fields
      const parseJsonField = (field: any) => {
        if (!field) return null;
        if (typeof field === "object") return field;
        try {
          return JSON.parse(field);
        } catch {
          return null;
        }
      };

      // Convert trip data to load format for display
      const loadData = (loadsData || []).map((trip: any) => {
        const clientDetails = parseJsonField(trip.clientdetails);
        const pickupLocations = parseJsonField(trip.pickuplocations);
        const dropoffLocations = parseJsonField(trip.dropofflocations);

        return {
          ...trip,
          client: clientDetails?.name || "",
          commodity: trip.cargo || "",
          etaPickup:
            pickupLocations?.[0]?.scheduled_time || trip.startdate || "",
          etaDropoff:
            dropoffLocations?.[0]?.scheduled_time || trip.enddate || "",
          loadingLocation: trip.origin || "",
          dropOffPoint: trip.destination || "",
        };
      });

      console.log("Raw loads data:", loadsData);
      console.log("Raw loads count:", loadsData?.length || 0);
      console.log("Processed load data:", loadData);
      console.log("Processed loads count:", loadData?.length || 0);

      setLoads(loadData);
      setClients(clientsData || []);
      setVehicles(vehiclesData || []);
      setCostCenters(costCentersData || []);
      setAvailableStopPoints([]);
    } catch (err) {
      console.error("Error fetching data:", err);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Vehicle type options
  const vehicleTypeOptions = ["Horse", "Tanker"];

  // const vehicleTypeOptions = [
  //   "TAUTLINER",
  //   "TAUT X-BRDER - BOTSWANA",
  //   "TAUT X-BRDER - NAMIBIA",
  //   "CITRUS LOAD (+1 DAY STANDING FPT)",
  //   "14M/15M COMBO (NEW)",
  //   "14M/15M REEFER",
  //   "9 METER (NEW)",
  //   "8T JHB (NEW - EPS)",
  //   "8T JHB (NEW) - X-BRDER - MOZ",
  //   "8T JHB (OLD)",
  //   "14 TON CURTAIN",
  //   "1TON BAKKIE",
  // ];

  // Filter vehicles based on selected type
  const filteredVehicles = useMemo(() => {
    if (!selectedVehicleType) return vehicles;

    const keywords = {
      TAUTLINER: ["taut", "liner"],
      "TAUT X-BRDER - BOTSWANA": ["taut", "botswana", "x-border"],
      "TAUT X-BRDER - NAMIBIA": ["taut", "namibia", "x-border"],
      "CITRUS LOAD (+1 DAY STANDING FPT)": ["citrus", "fpt"],
      "14M/15M COMBO (NEW)": ["14m", "15m", "combo"],
      "14M/15M REEFER": ["14m", "15m", "reefer"],
      "9 METER (NEW)": ["9m", "9 meter"],
      "8T JHB (NEW - EPS)": ["8t", "8 ton", "jhb"],
      "8T JHB (NEW) - X-BRDER - MOZ": ["8t", "8 ton", "jhb", "moz"],
      "8T JHB (OLD)": ["8t", "8 ton", "jhb", "old"],
      "14 TON CURTAIN": ["14 ton", "curtain"],
      "1TON BAKKIE": ["1 ton", "bakkie"],
    };

    const typeKeywords =
      keywords[selectedVehicleType as keyof typeof keywords] || [];

    return vehicles.filter((vehicle) => {
      const searchText =
        `${vehicle.make} ${vehicle.model} ${vehicle.sub_model} ${vehicle.vehicle_type}`.toLowerCase();
      return typeKeywords.some((keyword: string) =>
        searchText.includes(keyword.toLowerCase()),
      );
    });
  }, [vehicles, selectedVehicleType]);

  // Memoized vehicle and driver lookups
  const vehicleMap = useMemo(
    () => new Map(vehicles.map((v) => [v.id, v.registration_number])),
    [vehicles],
  );

  const driverMap = useMemo(
    () => new Map(drivers.map((d) => [d.id, `${d.first_name} ${d.surname}`])),
    [drivers],
  );

  // Calculate distance between two coordinates
  const calculateDistance = useCallback(
    (lat1: any, lon1: any, lat2: any, lon2: any) => {
      const R = 6371; // Earth's radius in km
      const dLat = ((lat2 - lat1) * Math.PI) / 180;
      const dLon = ((lon2 - lon1) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((lat1 * Math.PI) / 180) *
          Math.cos((lat2 * Math.PI) / 180) *
          Math.sin(dLon / 2) *
          Math.sin(dLon / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      return R * c;
    },
    [],
  );

  // Get pickup location coordinates directly from stored DB coordinates
  const getPickupCoordinates = useCallback(async (location: unknown) => {
    if (!location) return null;

    const normalizedLocation = normalizeLocationInput(location);
    if (normalizedLocation.point) {
      return {
        lat: normalizedLocation.point.lat,
        lon: normalizedLocation.point.lng,
      };
    }

    console.warn(
      "Missing DB coordinates for pickup location:",
      normalizedLocation,
    );
    return null;
  }, []);

  // Get sorted drivers by distance from pickup location
  const getSortedDriversByDistance = useCallback(
    async (pickupLocation: any) => {
      if (!pickupLocation) return drivers;

      const pickupCoords = await getPickupCoordinates(pickupLocation);
      if (!pickupCoords) return drivers;

      // Use stored vehicle tracking data
      const driversWithDistance = drivers.map((driver: any) => {
        // Find matching vehicle by driver name
        const trackingData = Array.isArray(vehicleTrackingData)
          ? vehicleTrackingData
          : [];
        const driverFullName = `${driver.first_name} ${driver.surname}`
          .trim()
          .toLowerCase();
        // Calculate similarity between two strings
        const calculateSimilarity = (str1: string, str2: string) => {
          const longer = str1.length > str2.length ? str1 : str2;
          const shorter = str1.length > str2.length ? str2 : str1;
          if (longer.length === 0) return 1.0;
          const editDistance = (s1: string, s2: string) => {
            const costs = [];
            for (let i = 0; i <= s2.length; i++) {
              let lastValue = i;
              for (let j = 0; j <= s1.length; j++) {
                if (i === 0) costs[j] = j;
                else if (j > 0) {
                  let newValue = costs[j - 1];
                  if (s1.charAt(j - 1) !== s2.charAt(i - 1))
                    newValue =
                      Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
                  costs[j - 1] = lastValue;
                  lastValue = newValue;
                }
              }
              if (i > 0) costs[s1.length] = lastValue;
            }
            return costs[s1.length];
          };

          return (
            (longer.length - editDistance(longer, shorter)) / longer.length
          );
        };

        const dbDriverName =
          `${driver.first_name} ${driver.surname}`.toLowerCase();
        let bestVehicleMatch: any = null;
        let bestMatchScore = 0;

        trackingData.forEach((vehicle: any) => {
          if (!vehicle.driver_name || vehicle.driver_name === "UNKNOWN") return;

          const cleanTrackingName = vehicle.driver_name
            .replace(/\d+/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase();
          const similarity = calculateSimilarity(
            dbDriverName,
            cleanTrackingName,
          );

          if (similarity > 0.7 && similarity > bestMatchScore) {
            bestVehicleMatch = vehicle;
            bestMatchScore = similarity;
          }
        });

        const matchingVehicle = bestVehicleMatch;

        if (matchingVehicle?.latitude && matchingVehicle?.longitude) {
          const distance = calculateDistance(
            pickupCoords.lat,
            pickupCoords.lon,
            parseFloat(matchingVehicle.latitude),
            parseFloat(matchingVehicle.longitude),
          );
          return { ...driver, distance: Math.round(distance * 10) / 10 };
        }

        return { ...driver, distance: null };
      });

      // Sort by distance (closest first, then drivers without coordinates)
      return driversWithDistance.sort((a, b) => {
        if (a.distance === null && b.distance === null) return 0;
        if (a.distance === null) return 1;
        if (b.distance === null) return -1;
        return a.distance - b.distance;
      });
    },
    [drivers, calculateDistance, getPickupCoordinates, vehicleTrackingData],
  );

  // State for sorted drivers
  const [sortedDrivers, setSortedDrivers] = useState(drivers);
  const [isCalculatingDistance, setIsCalculatingDistance] = useState(false);

  // Preview route when locations change (only for national trips) - without saving
  useEffect(() => {
    const previewRoute = async () => {
      if (!loadingLocation || !dropOffPoint) {
        setOptimizedRoute(null);
        setRouteEtaDistance(null);
        return;
      }

      if (tripType !== "national") {
        return;
      }

      setIsOptimizing(true);
      try {
        // Get waypoints from selected stop points
        const selectedStopPoints = getSelectedStopPointsData();
        const waypoints = selectedStopPoints.map((point) => {
          // Calculate centroid of polygon for waypoint
          const coords = point?.coordinates || null;
          const avgLat =
            coords.reduce((sum: number, coord: number[]) => sum + coord[0], 0) /
            coords.length;
          const avgLng =
            coords.reduce((sum: number, coord: number[]) => sum + coord[1], 0) /
            coords.length;
          return `${avgLng},${avgLat}`;
        });

        // Use preview endpoint that doesn't save to database
        const response = await fetch("/api/routes/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            origin: loadingLocation,
            destination: dropOffPoint,
            pickupTime: etaPickup,
            waypoints: waypoints,
          }),
        });

        if (response.ok) {
          const routeData = await response.json();
          setOptimizedRoute(routeData);

          const route = routeData?.route;
          if (route) {
            setRouteEtaDistance({
              duration: route.duration || "",
              distance: route.distance || "",
              eta: route.eta || "",
              totalDurationWithBreaks: route.totalDurationWithBreaks || "",
            });
          } else {
            setRouteEtaDistance(null);
          }
        }
      } catch (error) {
        console.error("Route preview failed:", error);
      }
      setIsOptimizing(false);
    };

    previewRoute();
  }, [
    loadingLocation,
    dropOffPoint,
    orderNumber,
    etaPickup,
    tripType,
    JSON.stringify(stopPoints),
  ]);

  // Update sorted drivers when pickup location changes
  useEffect(() => {
    if (loadingLocation) {
      getSortedDriversByDistance(loadingLocation).then((sorted) => {
        setSortedDrivers(sorted);
        setAvailableDrivers(sorted);
      });
    } else {
      setSortedDrivers(drivers);
      setAvailableDrivers(drivers);
    }
  }, [loadingLocation, getSortedDriversByDistance, drivers]);

  // Calculate estimated distance and duration when locations change (uses Google Directions for accurate driving route)
  useEffect(() => {
    const calculateRouteDistance = async () => {
      if (!loadingLocation || !dropOffPoint) {
        setEstimatedDistance(0);
        setEstimatedDuration("");
        return;
      }

      try {
        const originPoint = normalizedLoadingLocationData.point;
        const destPoint = normalizedDropOffPointData.point;

        if (!originPoint || !destPoint) {
          setEstimatedDistance(0);
          setEstimatedDuration("");
          return;
        }

        const loadGoogleMaps = (): Promise<void> =>
          new Promise((resolve) => {
            if (window.google?.maps) {
              resolve();
              return;
            }
            const existingScript = document.querySelector(
              `script[src*="maps.googleapis.com"]`,
            );
            if (existingScript) {
              const check = setInterval(() => {
                if (window.google?.maps) {
                  clearInterval(check);
                  resolve();
                }
              }, 100);
              return;
            }
            const script = document.createElement("script");
            script.src = `https://maps.googleapis.com/maps/api/js?key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_TOKEN}&libraries=places`;
            script.async = true;
            script.defer = true;
            script.onload = () => resolve();
            script.onerror = () => resolve();
            document.head.appendChild(script);
          });

        await loadGoogleMaps();

        if (!window.google?.maps) return;

        const selectedStopPoints = getSelectedStopPointsData();
        const waypoints = selectedStopPoints.map((point) => {
          const coords = point?.coordinates || [];
          const avgLat =
            coords.reduce((sum: number, coord: number[]) => sum + coord[0], 0) /
            coords.length;
          const avgLng =
            coords.reduce((sum: number, coord: number[]) => sum + coord[1], 0) /
            coords.length;
          return {
            location: { lat: avgLat, lng: avgLng },
            stopover: true,
          };
        });

        const directionsService = new google.maps.DirectionsService();
        directionsService.route(
          {
            origin: { lat: originPoint.lat, lng: originPoint.lng },
            destination: { lat: destPoint.lat, lng: destPoint.lng },
            waypoints,
            travelMode: google.maps.TravelMode.DRIVING,
            unitSystem: google.maps.UnitSystem.METRIC,
          },
          (response, status) => {
            if (
              status === google.maps.DirectionsStatus.OK &&
              response?.routes?.[0]
            ) {
              const route = response.routes[0];
              let totalDistanceMeters = 0;
              let totalDurationSeconds = 0;
              route.legs.forEach((leg) => {
                totalDistanceMeters += leg.distance?.value || 0;
                totalDurationSeconds += leg.duration?.value || 0;
              });
              const distanceKm = Math.round(totalDistanceMeters / 1000);
              const hours = Math.floor(totalDurationSeconds / 3600);
              const minutes = Math.round((totalDurationSeconds % 3600) / 60);
              const durationText =
                hours > 0 ? `${hours} hr ${minutes} min` : `${minutes} min`;
              setEstimatedDistance(distanceKm);
              setEstimatedDuration(durationText);
            }
          },
        );
      } catch (error) {
        console.error("Error calculating distance:", error);
      }
    };

    calculateRouteDistance();
  }, [
    loadingLocation,
    dropOffPoint,
    normalizedLoadingLocation,
    normalizedDropOffPoint,
    normalizedLoadingLocationData,
    normalizedDropOffPointData,
    JSON.stringify(stopPoints),
  ]);

  // Rate Card Calculation Function
  const calculateRateCardCost = useCallback(
    (vehicleType: string, kms: number, days: number) => {
      if (
        !vehicleType ||
        !RATE_CARD_SYSTEM[vehicleType as keyof typeof RATE_CARD_SYSTEM]
      ) {
        return {
          fuel_cost: 0,
          base_cost: 0,
          transport_cost: 0,
          extra_stop_cost: 0,
          standing_day_cost: 0,
          profit_amount: 0,
          total_transport: 0,
          ppk_cost: 0,
        };
      }

      const rateCard =
        RATE_CARD_SYSTEM[vehicleType as keyof typeof RATE_CARD_SYSTEM];

      // Rate Card Components
      const fuel_cost = rateCard.fuel_rate; // Fixed fuel component
      const base_cost = rateCard.base_rate; // Fixed base rate
      const ppk_cost = kms * rateCard.ppk; // Per kilometer cost
      const extra_stop_cost = rateCard.extra_stop || 0;
      const standing_day_cost =
        ((rateCard as any).standing_day_cost || 0) * (days > 1 ? days - 1 : 0);

      // Transport Cost = Fuel + Base + PPK + Standing Days
      const transport_cost =
        fuel_cost + base_cost + ppk_cost + standing_day_cost;

      // Profit Calculation
      const profit_amount = transport_cost * rateCard.profit_margin;

      // Total Transport = Transport + Profit + Extra Stops
      const total_transport = transport_cost + profit_amount + extra_stop_cost;

      return {
        fuel_cost,
        base_cost,
        transport_cost,
        extra_stop_cost,
        standing_day_cost,
        profit_amount,
        total_transport,
        ppk_cost,
      };
    },
    [RATE_CARD_SYSTEM],
  );

  // Calculate costs when relevant values change
  useEffect(() => {
    if (selectedVehicleType && estimatedDistance > 0) {
      const costBreakdown = calculateRateCardCost(
        selectedVehicleType,
        estimatedDistance,
        tripDays,
      );

      setApproximateFuelCost(costBreakdown.fuel_cost);
      setApproximatedVehicleCost(
        costBreakdown.base_cost + costBreakdown.ppk_cost,
      );
      setApproximatedDriverCost(
        costBreakdown.standing_day_cost + costBreakdown.extra_stop_cost,
      );
      setTotalVehicleCost(costBreakdown.total_transport);

      // CPK = total cost per kilometer
      const cpk =
        estimatedDistance > 0
          ? costBreakdown.total_transport / estimatedDistance
          : 0;
      setApproximatedCPK(cpk);
    } else {
      // Reset values when no vehicle type selected
      setApproximateFuelCost(0);
      setApproximatedVehicleCost(0);
      setApproximatedDriverCost(0);
      setTotalVehicleCost(0);
      setApproximatedCPK(0);
    }
  }, [selectedVehicleType, estimatedDistance, tripDays, calculateRateCardCost]);

  // Note: Vehicle and driver costs are now handled by the rate card system
  // Legacy cost calculations removed to prevent conflicts with rate card system

  // Calculate total cost using rate card system
  useEffect(() => {
    if (selectedVehicleType && estimatedDistance > 0) {
      const costBreakdown = calculateRateCardCost(
        selectedVehicleType,
        estimatedDistance,
        tripDays,
      );
      const total = costBreakdown.total_transport;
      setTotalVehicleCost(total);
    } else {
      const total =
        approximateFuelCost + approximatedVehicleCost + approximatedDriverCost;
      setTotalVehicleCost(total);
    }
  }, [
    selectedVehicleType,
    estimatedDistance,
    tripDays,
    approximateFuelCost,
    approximatedVehicleCost,
    approximatedDriverCost,
    calculateRateCardCost,
  ]);

  // Calculate distance from point to route line
  const distanceToRoute = useCallback(
    (pointLat: number, pointLng: number, routeCoords: [number, number][]) => {
      if (!routeCoords || routeCoords.length < 2) return Infinity;

      let minDistance = Infinity;
      for (let i = 0; i < routeCoords.length - 1; i++) {
        const [lng1, lat1] = routeCoords[i];
        const [lng2, lat2] = routeCoords[i + 1];

        // Distance from point to line segment
        const A = pointLat - lat1;
        const B = pointLng - lng1;
        const C = lat2 - lat1;
        const D = lng2 - lng1;

        const dot = A * C + B * D;
        const lenSq = C * C + D * D;
        let param = -1;
        if (lenSq !== 0) param = dot / lenSq;

        let xx, yy;
        if (param < 0) {
          xx = lat1;
          yy = lng1;
        } else if (param > 1) {
          xx = lat2;
          yy = lng2;
        } else {
          xx = lat1 + param * C;
          yy = lng1 + param * D;
        }

        const distance = calculateDistance(pointLat, pointLng, xx, yy);
        minDistance = Math.min(minDistance, distance);
      }
      return minDistance;
    },
    [calculateDistance],
  );

  // All stop points (no filtering)
  const filteredStopPoints = useMemo(() => {
    return availableStopPoints.filter((point: any) => {
      if (!point.coordinates) return false;

      try {
        const coordPairs = point.coordinates
          .split(" ")
          .filter((coord: string) => coord.trim())
          .map((coord: string) => {
            const [lat, lng] = coord.split(",");
            return [parseFloat(lat), parseFloat(lng)];
          })
          .filter(
            (pair: [number, number]) => !isNaN(pair[0]) && !isNaN(pair[1]),
          );

        return coordPairs.length > 0;
      } catch (error) {
        return false;
      }
    });
  }, [availableStopPoints]);

  // Get selected stop points with coordinates
  const getSelectedStopPointsData = () => {
    return stopPoints
      .map((pointId) => {
        const point = availableStopPoints.find(
          (p: any) => p.id.toString() === pointId,
        );
        if (point?.coordinates) {
          try {
            const coordPairs = point.coordinates
              .split(" ")
              .filter((coord: string) => coord.trim())
              .map((coord: string) => {
                const [lat, lng] = coord.split(",");
                return [parseFloat(lat), parseFloat(lng)];
              })
              .filter(
                (pair: [number, number]) => !isNaN(pair[0]) && !isNaN(pair[1]),
              );

            return {
              id: point.id,
              name: point.name,
              coordinates: coordPairs,
            };
          } catch (error) {
            console.error("Error parsing coordinates:", error);
            return null;
          }
        }
        return null;
      })
      .filter(
        (
          point,
        ): point is { id: number; name: string; coordinates: number[][] } =>
          Boolean(point),
      );
  };

  // Optimized handlers with useCallback
  const handleDriverChange = useCallback(
    (driverIndex: number, driverId: string) => {
      const selectedDriver = drivers.find((d: any) => d.id === driverId);
      setDriverAssignments((prev) => {
        const updated = [...prev];
        updated[driverIndex] = {
          id: driverId,
          name: selectedDriver?.surname || "",
          first_name: selectedDriver?.first_name || "",
          surname: selectedDriver?.surname || "",
        };
        return updated;
      });

      // Show driver location on map
      if (selectedDriver) {
        const driverFullName =
          `${selectedDriver.first_name} ${selectedDriver.surname}`
            .trim()
            .toLowerCase();
        const trackingData = Array.isArray(vehicleTrackingData)
          ? vehicleTrackingData
          : [];
        // Calculate similarity between two strings
        const calculateSimilarity = (str1: string, str2: string) => {
          const longer = str1.length > str2.length ? str1 : str2;
          const shorter = str1.length > str2.length ? str2 : str1;
          if (longer.length === 0) return 1.0;

          const editDistance = (s1: string, s2: string) => {
            const costs = [];
            for (let i = 0; i <= s2.length; i++) {
              let lastValue = i;
              for (let j = 0; j <= s1.length; j++) {
                if (i === 0) costs[j] = j;
                else if (j > 0) {
                  let newValue = costs[j - 1];
                  if (s1.charAt(j - 1) !== s2.charAt(i - 1))
                    newValue =
                      Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
                  costs[j - 1] = lastValue;
                  lastValue = newValue;
                }
              }
              if (i > 0) costs[s1.length] = lastValue;
            }
            return costs[s1.length];
          };

          return (
            (longer.length - editDistance(longer, shorter)) / longer.length
          );
        };

        const selectedDriverName =
          `${selectedDriver.first_name} ${selectedDriver.surname}`.toLowerCase();
        let bestDriverMatch: any = null;
        let bestDriverScore = 0;

        trackingData.forEach((vehicle: any) => {
          if (!vehicle.driver_name || vehicle.driver_name === "UNKNOWN") return;

          const cleanTrackingName = vehicle.driver_name
            .replace(/\d+/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase();
          const similarity = calculateSimilarity(
            selectedDriverName,
            cleanTrackingName,
          );

          if (similarity > 0.7 && similarity > bestDriverScore) {
            bestDriverMatch = vehicle;
            bestDriverScore = similarity;
          }
        });

        const matchingVehicle = bestDriverMatch;

        if (matchingVehicle?.latitude && matchingVehicle?.longitude) {
          setSelectedDriverLocation({
            driver: selectedDriver,
            vehicle: matchingVehicle,
            latitude: parseFloat(matchingVehicle.latitude),
            longitude: parseFloat(matchingVehicle.longitude),
          });
        }
      }
    },
    [drivers, vehicleTrackingData],
  );

  const addDriver = useCallback(() => {
    setDriverAssignments((prev) => [
      ...prev,
      { id: "", name: "", first_name: "", surname: "" },
    ]);
  }, []);

  // Auto-select closest driver when dropdown is opened
  const handleDriverDropdownOpen = useCallback(
    async (driverIndex: number) => {
      if (!normalizedLoadingLocation) return;

      setIsCalculatingDistance(true);
      try {
        const sorted = await getSortedDriversByDistance(
          normalizedLoadingLocation,
        );
        setSortedDrivers(sorted);

        // Auto-select closest driver if available
        const closestDriver = sorted.find((d) => d.distance !== null);
        if (closestDriver) {
          handleDriverChange(driverIndex, closestDriver.id);
        }
      } catch (error) {
        console.error("Error calculating driver distances:", error);
      }
      setIsCalculatingDistance(false);
    },
    [normalizedLoadingLocation, getSortedDriversByDistance, handleDriverChange],
  );

  // Helper to get assigned vehicles/drivers display
  const getAssignmentsDisplay = (load: any) => {
    const assignments =
      load.vehicleAssignments || load.vehicle_assignments || [];
    if (!assignments.length) return "Unassigned";

    return assignments
      .map((assignment: any) => {
        const vehicleName = assignment.vehicle?.name || "Unknown Vehicle";
        const driverNames =
          assignment.drivers
            ?.map((d: any) => d.name)
            .filter(Boolean)
            .join(", ") || "No Driver";
        return `${vehicleName} (${driverNames})`;
      })
      .join("; ");
  };

  // Parse JSON fields safely
  const parseJsonField = (field: any) => {
    if (!field) return [];
    if (Array.isArray(field)) return field;
    try {
      return JSON.parse(field);
    } catch {
      return [];
    }
  };

  const [summaryOpen, setSummaryOpen] = useState(false);
  const [selectedLoad, setSelectedLoad] = useState<any | null>(null);
  // Routing assigned items
  const [assignedItems, setAssignedItems] = useState<any[]>([]);
  // Left items available to assign
  const [leftItems, setLeftItems] = useState<any[]>([
    {
      id: "a",
      title: "VINCEMUS INVESTMENTS (P...)",
      addr: "Johannesburg, South Africa",
      addr2: "Estcourt, 3310, South Africa",
    },
    { id: "b", title: "TRADELANDER 5 CC", addr: "Randfontein, South Africa" },
  ]);

  // Mileage helpers: opening reading uses trips.created_at, closing uses
  // the last trips.status_history entry (text[] of JSON strings).
  const parseStatusHistory = (raw: any): any[] => {
    if (!raw) return [];
    let value = raw;
    if (typeof value === "string") {
      try {
        value = JSON.parse(value);
      } catch {
        return [];
      }
    }
    if (!Array.isArray(value)) return [];
    return value
      .map((entry) => {
        if (typeof entry !== "string") return entry;
        try {
          return JSON.parse(entry);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  };

  const getLastStatusTimestamp = (history: any[]): string => {
    let latest: number | null = null;
    history.forEach((entry) => {
      const raw = entry?.timestamp || entry?.recorded_at;
      if (!raw) return;
      const ms = new Date(raw).getTime();
      if (Number.isNaN(ms)) return;
      if (latest === null || ms > latest) latest = ms;
    });
    return latest !== null ? new Date(latest).toISOString() : "";
  };

  const getVehicleRegistration = (trip: any): string => {
    const assignments = parseJsonField(trip.vehicleassignments) || [];
    const fromAssignment = assignments[0]?.vehicle?.name;
    if (fromAssignment) return String(fromAssignment).trim();
    if (typeof trip.vehicle === "string" && trip.vehicle.trim()) {
      return trip.vehicle.trim();
    }
    const vehicles = parseJsonField(trip.vehicles) || [];
    const fromVehicles = vehicles[0]?.name || vehicles[0]?.registration_number;
    return fromVehicles ? String(fromVehicles).trim() : "";
  };

  const toIsoOrEmpty = (value: any): string => {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toISOString();
  };

  const formatMileageTime = (value: string | null) => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("en-ZA", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  const handleExportTripSummary = async (trip: any) => {
    const assignments = parseJsonField(trip.vehicleassignments) || [];
    const vehicle = assignments[0]?.vehicle?.name || "";
    const trailer = assignments[0]?.trailer?.name || "";
    const driverName = assignments[0]?.drivers?.map((d: any) => d.name || `${d.first_name} ${d.surname}`).filter(Boolean).join(", ") || "";
    const clientDetails = parseJsonField(trip.clientdetails);
    const selectedClient = parseJsonField(trip.selectedclient || trip.selectedClient);
    const clientName = clientDetails?.name || selectedClient?.name || trip.client || trip.selectedclient || "";
    const pickupLocations = parseJsonField(trip.pickuplocations) || [];
    const dropoffLocations = parseJsonField(trip.dropofflocations) || [];
    const selectedStopPoints = parseJsonField(trip.selectedstoppoints || trip.selectedStopPoints) || [];
    const stopsData = Array.isArray(trip.stops_data) ? trip.stops_data : [];

    const loadDate = trip.startdate || trip.startDate || trip.created_at?.split("T")[0] || "";

    const pickup = pickupLocations[0]?.location || pickupLocations[0]?.address || trip.origin || "";
    const dropoff = dropoffLocations[0]?.location || dropoffLocations[0]?.address || trip.destination || "";
    const stopPoints = selectedStopPoints.map((sp: any) => sp.name || sp.location || sp.address || "").filter(Boolean).join("; ") || "-";

    const statusMap: Record<string, string> = {};
    stopsData.forEach((entry: any) => {
      const s = entry.status;
      const ts = entry.timestamp || entry.recorded_at;
      if (!statusMap[s] && ts) {
        statusMap[s] = new Date(ts).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" });
      }
    });

    const status1 = statusMap["pending"] || "";
    const status2 = statusMap["accepted"] || "";
    const status3 = statusMap["arrived-at-loading"] || "";
    const status4 = statusMap["staging-area"] || "";
    const status5 = statusMap["loading"] || "";
    const status6 = statusMap["on-trip"] || "";
    const status7 = statusMap["offloading"] || "";
    const status8 = statusMap["end-trip-after-offloading"] || "";

    let totalTime = "";
    if (stopsData.length >= 2) {
      const first = new Date(stopsData[0].timestamp || stopsData[0].recorded_at);
      const last = new Date(stopsData[stopsData.length - 1].timestamp || stopsData[stopsData.length - 1].recorded_at);
      const diffMs = last.getTime() - first.getTime();
      const hours = Math.floor(diffMs / 3600000);
      const mins = Math.floor((diffMs % 3600000) / 60000);
      totalTime = `${hours}h ${mins}m`;
    }

    let openingKm = "";
    let closingKm = "";
    let actualKm = "";
    let openingKmTime = "";
    let closingKmTime = "";

    const mileageVehicle = getVehicleRegistration(trip);
    const openingAt = toIsoOrEmpty(trip.created_at);
    const closingAt =
      getLastStatusTimestamp(parseStatusHistory(trip.status_history)) ||
      toIsoOrEmpty(trip.enddate || trip.end_date);

    if (mileageVehicle && openingAt) {
      try {
        const params = new URLSearchParams({
          reg: mileageVehicle,
          openingAt,
        });
        if (closingAt) params.set("closingAt", closingAt);

        const res = await fetch(`/api/vehicle/mileage/trip?${params.toString()}`);
        if (res.ok) {
          const mileageData = await res.json();
          const opening = mileageData?.opening;
          const closing = mileageData?.closing;

          if (opening?.km != null) {
            openingKm = String(opening.km);
            openingKmTime = formatMileageTime(opening.time);
          }
          if (closing?.km != null) {
            closingKm = String(closing.km);
            closingKmTime = formatMileageTime(closing.time);
          }
          if (opening?.km != null && closing?.km != null) {
            actualKm = String(closing.km - opening.km);
          }
        }
      } catch (err) {
        console.error("Mileage API error:", err);
      }
    }

    const row = {
      "Load nr": trip.trip_id || "",
      "Load date": loadDate,
      "Client": clientName,
      "Order number": trip.ordernumber || "",
      "Commodity": trip.cargo || "",
      "Pick Up": pickup,
      "Drop off": dropoff,
      "Stop Points": stopPoints,
      "Horse": vehicle,
      "Trailer": trailer,
      "Driver Name": driverName,
      "Expected KM": trip.estimated_distance || "",
      "Opening KM": openingKm,
      "Opening KM time": openingKmTime,
      "Closing KM": closingKm,
      "Closing KM time": closingKmTime,
      "Actual KM": actualKm,
      "Trip Status 1 - Pending": status1,
      "Trip Status 2 - Accepted": status2,
      "Trip Status 3 - Arrived at Loading": status3,
      "Trip Status 4 - Staging Area": status4,
      "Trip Status 5 - Loading": status5,
      "Trip Status 6 - On Trip": status6,
      "Trip Status 7 - Offloading": status7,
      "Trip Status 8 - End Trip After Offloading": status8,
      "Total Time": totalTime,
    };

    const ws = XLSX.utils.json_to_sheet([row]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Trip Summary");

    const keys = Object.keys(row);
    ws["!cols"] = keys.map((key) => {
      const maxLen = Math.max(
        key.length,
        ...[row[key]].map((v) => String(v).length)
      );
      return { wch: Math.min(maxLen + 2, 50) };
    });
    ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 0, c: keys.length - 1 } }) };

    XLSX.writeFile(wb, `${trip.trip_id || "trip-summary"}.xlsx`);
  };

  const handleCreateClick = (e: React.FormEvent) => {
    e.preventDefault();
    handleCreate();
  };

  const handleClientSelect = (clientData: any) => {
    if (
      typeof clientData === "object" &&
      (clientData.address || clientData.coordinates || clientData.coords)
    ) {
      setSelectedClient(clientData);
      setClient(clientData.name);
      setManualClientName(""); // Clear manual input
      setShowAddressPopup(true);
    } else {
      setClient(
        typeof clientData === "string" ? clientData : clientData?.name || "",
      );
      setSelectedClient(clientData);
      setManualClientName(""); // Clear manual input
    }
  };

  const handleUseAsPickup = () => {
    if (
      selectedClient?.address ||
      selectedClient?.coordinates ||
      selectedClient?.coords
    ) {
      setLoadingLocation(selectedClient);
    }
    setShowAddressPopup(false);
  };

  const handleUseAsDropoff = () => {
    if (
      selectedClient?.address ||
      selectedClient?.coordinates ||
      selectedClient?.coords
    ) {
      setDropOffPoint(selectedClient);
    }
    setShowAddressPopup(false);
  };

  const handleSkipAddress = () => {
    setShowAddressPopup(false);
  };

  const handleCreate = async () => {
    try {
      // Save route to database only when creating the load
      let routeId = null;
      if (
        tripType === "national" &&
        normalizedLoadingLocation &&
        normalizedDropOffPoint
      ) {
        try {
          const selectedStopPoints = getSelectedStopPointsData();
          const waypoints = selectedStopPoints.map((point: any) => {
            const coords = point.coordinates;
            const avgLng =
              coords.reduce((sum: any, coord: number) => sum + coord, 0) /
              coords.length;
            const avgLat =
              coords.reduce((sum: any, coord: number) => sum + coord, 0) /
              coords.length;
            return `${avgLng},${avgLat}`;
          });

          const routeResponse = await fetch("/api/routes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              origin: loadingLocation,
              destination: dropOffPoint,
              orderId: orderNumber,
              pickupTime: etaPickup,
              waypoints: waypoints,
            }),
          });

          if (routeResponse.ok) {
            const routeData = await routeResponse.json();
            routeId = routeData.route?.id;
          }
        } catch (routeError) {
          console.error("Error saving route:", routeError);
          // Continue with load creation even if route saving fails
        }
      }

      const generatedTripId = `LOAD-${Date.now()}`;

      const loadingPoint = normalizedLoadingLocationData.point;
      const dropoffPoint = normalizedDropOffPointData.point;

      const tripData = {
        // automated trip id
        trip_id: generatedTripId,
        ordernumber: orderNumber,
        rate: rate,
        cargo: commodity,
        origin: normalizedLoadingLocation || "",
        destination: normalizedDropOffPoint || "",
        notes: comment,
        status: "pending",
        startdate: etaPickup ? etaPickup.split("T")[0] : null,
        enddate: etaDropoff ? etaDropoff.split("T")[0] : null,
        route: routeId ? routeId.toString() : null, // Link to saved route

        clientdetails: selectedClient
          ? {
              name: selectedClient.name,
              email: "",
              phone: selectedClient.phone || "",
              address: selectedClient.address || "",
              contactPerson: selectedClient.contact_person || "",
              client_id: selectedClient.client_id || "",
              vat_number: selectedClient.vat_number || "",
            }
          : {
              name: client,
              email: "",
              phone: "",
              address: "",
              contactPerson: "",
            },
        pickuplocations: [
          {
            location: normalizedLoadingLocation || "",
            address: normalizedLoadingLocation || "",
            coordinates: loadingPoint
              ? `${loadingPoint.lng},${loadingPoint.lat}`
              : null,
            point: loadingPoint,
            polygon: normalizedLoadingLocationData.polygon,
            scheduled_time: etaPickup || "",
          },
        ],
        dropofflocations: [
          {
            location: normalizedDropOffPoint || "",
            address: normalizedDropOffPoint || "",
            coordinates: dropoffPoint
              ? `${dropoffPoint.lng},${dropoffPoint.lat}`
              : null,
            point: dropoffPoint,
            polygon: normalizedDropOffPointData.polygon,
            scheduled_time: etaDropoff || "",
          },
        ],
        vehicleassignments: [
          {
            drivers: driverAssignments,
            vehicle: {
              id: selectedVehicleId,
              name: selectedVehicleId
                ? vehicles.find((v) => v.id.toString() === selectedVehicleId)
                    ?.registration_number || ""
                : "",
            },
            trailer: {
              id: selectedTrailerId,
              name: selectedTrailerId
                ? vehicles.find((v) => v.id.toString() === selectedTrailerId)
                    ?.registration_number || ""
                : "",
            },
          },
        ],
        trip_type: tripType,
        selected_stop_points: tripType === "national" ? stopPoints : [],
        selected_vehicle_type: selectedVehicleType,
        approximate_fuel_cost: approximateFuelCost,
        approximated_cpk: approximatedCPK,
        approximated_vehicle_cost: approximatedVehicleCost,
        approximated_driver_cost: approximatedDriverCost,
        total_vehicle_cost: totalVehicleCost,
        estimated_distance: estimatedDistance,
        fuel_price_per_liter: parseFloat(fuelPricePerLiter) || null,
      };

      const { error } = await supabase.from("trips").insert([tripData]);
      if (error) throw error;

      // Mark assigned vehicle as unavailable
      if (selectedVehicleId) {
        try {
          await fetch(`/api/vehicles/${selectedVehicleId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              vehicle_available: false,
              vehicle_not_available_reason: "Assigned to Load",
            }),
          });
          setVehicles((prev) =>
            prev.map((v) =>
              v.id.toString() === selectedVehicleId
                ? {
                    ...v,
                    vehicle_available: false,
                    vehicle_not_available_reason: "Assigned to Load",
                  }
                : v,
            ),
          );
        } catch (err) {
          console.error("Error updating vehicle availability:", err);
        }
      }

      // Mark assigned drivers as unavailable
      const assignedDriverIds = driverAssignments
        .map((d) => d.id)
        .filter((id) => id);

      if (assignedDriverIds.length > 0) {
        try {
          await markDriversUnavailable(assignedDriverIds);
        } catch (error) {
          console.error("Error updating driver availability:", error);
        }
      }

      // Reset form
      setClient("");
      setSelectedClient(null);
      setManualClientName("");
      setCommodity("");
      setRate("");
      setOrderNumber("");
      setComment("");
      setEtaPickup("");
      setLoadingLocation("");
      setEtaDropoff("");
      setDropOffPoint("");
      setDriverAssignments([{ id: "", name: "" }]);
      setSelectedVehicleId("");
      setSelectedTrailerId("");
      setTripType("local");
      setStopPoints([]);
      setFuelPricePerLiter("");
      setSelectedVehicleType("");
      setShowSecondSection(false);
      setOptimizedRoute(null);
      setRouteEtaDistance(null);

      // Refresh data
      fetchData();

      showToast("Load created successfully!", "success");
    } catch (err) {
      console.error("Error creating load:", err);
      showToast("Something went wrong while creating the load", "error");
    }
  };

  return (
    <div className="p-6 space-y-6 w-full">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Load Plan</h1>
        <Button
          onClick={() => setShowLoadingLocationModal(true)}
          variant="outline"
          className="flex items-center gap-2"
        >
          <MapPin className="h-4 w-4" />
          Manage Loading Locations
        </Button>
      </div>

      <Tabs defaultValue="loads" className="w-full">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="loads">Loads</TabsTrigger>
          <TabsTrigger value="create">Create Load</TabsTrigger>
          {/* <TabsTrigger value="routing">Routing</TabsTrigger> */}
        </TabsList>

        <TabsContent value="loads" className="space-y-6">
          {/* Stats Section */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl border bg-white shadow-sm flex items-center space-x-4">
              <div>
                <Route className="h-8 w-8 text-blue-500" />
              </div>
              <div>
                <p className="text-sm text-gray-500">Total Loads</p>
                <p className="text-xl font-semibold">{loads.length}</p>
              </div>
            </div>
            <div className="p-4 rounded-xl border bg-white shadow-sm flex items-center space-x-4">
              <div>
                <CheckCircle className="h-8 w-8 text-green-500" />
              </div>
              <div>
                <p className="text-sm text-gray-500">Completed</p>
                <p className="text-xl font-semibold">
                  {loads.filter((l) => l.status === "completed").length}
                </p>
              </div>
            </div>
            <div className="p-4 rounded-xl border bg-white shadow-sm flex items-center space-x-4">
              <div>
                <Clock className="h-8 w-8 text-yellow-500" />
              </div>
              <div>
                <p className="text-sm text-gray-500">Pending</p>
                <p className="text-xl font-semibold">
                  {loads.filter((l) => l.status === "pending").length}
                </p>
              </div>
            </div>
            <div className="p-4 rounded-xl border bg-white shadow-sm flex items-center space-x-4">
              <div>
                <TrendingUp className="h-8 w-8 text-blue-500" />
              </div>
              <div>
                <p className="text-sm text-gray-500">In Transit</p>
                <p className="text-xl font-semibold">
                  {loads.filter((l) => l.status === "in-transit").length}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border shadow-sm">
            <div className="p-4">
              <Table>
                <TableHeader>
                  <TableRow className="bg-blue-100">
                    <TableHead>Client</TableHead>
                    <TableHead>Commodity</TableHead>
                    <TableHead>Rate</TableHead>
                    <TableHead>Pickup</TableHead>
                    <TableHead>Drop Off</TableHead>
                    <TableHead>Assignments</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loads.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={8}
                        className="text-center py-8 text-gray-500"
                      >
                        No trips available. Total loads: {loads.length}
                      </TableCell>
                    </TableRow>
                  ) : (
                    loads.map((row) => (
                      <TableRow key={row.id} className="hover:bg-muted/50">
                        <TableCell>{row.client}</TableCell>
                        <TableCell>{row.commodity}</TableCell>
                        <TableCell>{row.rate}</TableCell>
                        <TableCell>
                          {row.etaPickup
                            ? row.etaPickup.includes("T")
                              ? new Date(row.etaPickup).toLocaleString()
                              : row.etaPickup
                            : row.startdate || "-"}
                        </TableCell>
                        <TableCell>
                          {row.etaDropoff
                            ? row.etaDropoff.includes("T")
                              ? new Date(row.etaDropoff).toLocaleString()
                              : row.etaDropoff
                            : row.enddate || "-"}
                        </TableCell>
                        <TableCell className="max-w-xs truncate">
                          {(() => {
                            const assignments =
                              parseJsonField(row.vehicleassignments) || [];
                            if (!assignments.length) return "Unassigned";
                            return assignments
                              .map((assignment: any) => {
                                const vehicleName =
                                  assignment.vehicle?.name || "Unknown Vehicle";
                                const driverNames =
                                  assignment.drivers
                                    ?.map((d: any) => d.name)
                                    .filter(Boolean)
                                    .join(", ") || "No Driver";
                                return `${vehicleName} (${driverNames})`;
                              })
                              .join("; ");
                          })()}
                        </TableCell>
                        <TableCell>
                          <span
                            className={cn(
                              "px-2 py-1 rounded-full text-xs font-medium",
                              row.status === "completed"
                                ? "bg-green-100 text-green-800"
                                : row.status === "in-transit"
                                  ? "bg-blue-100 text-blue-800"
                                  : row.status === "pending"
                                    ? "bg-yellow-100 text-yellow-800"
                                    : "bg-red-100 text-red-800",
                            )}
                          >
                            {row.status || "pending"}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Button variant="ghost" size="sm" onClick={() => handleExportTripSummary(row)}>
                            <FileText className="h-4 w-4" />
                            Summary
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="create" className="space-y-6">
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Create New Load</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreate} className="space-y-6">
                  {/* Basic Load Information */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-4">
                      <Label htmlFor="client">Client</Label>
                      <div className="space-y-2">
                        <ClientDropdown
                          value={selectedClient ? client : ""}
                          onChange={handleClientSelect}
                          clients={clients}
                          placeholder="Select existing client"
                        />
                        <div className="text-center text-xs text-gray-500">
                          OR
                        </div>
                        <Input
                          value={manualClientName}
                          onChange={(e) => {
                            setManualClientName(e.target.value);
                            setClient(e.target.value);
                            setSelectedClient(null);
                          }}
                          placeholder="Type new client name"
                        />
                      </div>
                    </div>
                    <div className="space-y-4">
                      <div>
                        <Label htmlFor="commodity">Commodity</Label>
                        <CommodityDropdown
                          value={commodity}
                          onChange={setCommodity}
                          placeholder="Select commodity"
                        />
                      </div>
                      <div>
                        <Label htmlFor="orderNumber">Order Number</Label>
                        <Input
                          value={orderNumber}
                          onChange={(e) => setOrderNumber(e.target.value)}
                          placeholder="Order Number"
                        />
                      </div>
                    </div>

                    <div className="md:col-span-2">
                      <Label htmlFor="comment">Comment</Label>
                      <Input
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        placeholder="Comment"
                      />
                    </div>
                  </div>

                  {/* Location & Timing */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="etaPickup">ETA Pick Up</Label>
                      <DateTimePicker
                        value={etaPickup}
                        onChange={setEtaPickup}
                        placeholder="Select pickup date and time"
                      />
                    </div>
                    <div>
                      <Label htmlFor="loadingLocation">Loading Location</Label>
                      <ClientLoadingDropdown
                        label="Loading Location"
                        value={loadingLocation}
                        onChange={(value: any) => setLoadingLocation(value)}
                        placeholder="Search for client location"
                        clients={clients}
                      />
                    </div>
                    <div>
                      <Label htmlFor="etaDropoff">ETA Drop Off</Label>
                      <DateTimePicker
                        value={etaDropoff}
                        onChange={setEtaDropoff}
                        placeholder="Select drop-off date and time"
                      />
                    </div>
                    <div>
                      <ClientLocationDropdown
                        label="Drop Off Point"
                        value={dropOffPoint}
                        onChange={(value: any) => setDropOffPoint(value)}
                        placeholder="Search for drop off location"
                        clients={clients}
                      />
                    </div>
                  </div>

                  {/* Trip Type Selection */}
                  <div className="space-y-4">
                    <Label className="text-lg font-medium">Trip Type</Label>
                    <div className="flex space-x-6">
                      <div className="flex items-center space-x-2">
                        <input
                          type="radio"
                          id="local"
                          name="tripType"
                          value="local"
                          checked={tripType === "local"}
                          onChange={(e) => setTripType(e.target.value)}
                          className="w-4 h-4"
                        />
                        <Label htmlFor="local">Local Trip</Label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <input
                          type="radio"
                          id="national"
                          name="tripType"
                          value="national"
                          checked={tripType === "national"}
                          onChange={(e) => {
                            setTripType(e.target.value);
                            if (e.target.value === "national") {
                              fetchStopPoints();
                            }
                          }}
                          className="w-4 h-4"
                        />
                        <Label htmlFor="national">Long Distance</Label>
                      </div>
                    </div>
                  </div>

                  {/* Stop Points */}
                  <div className="space-y-4">
                    <div className="flex justify-between items-center">
                      <Label className="text-lg font-medium">Stop Points</Label>
                      <Button
                        type="button"
                        onClick={() => setStopPoints([...stopPoints, ""])}
                        size="sm"
                      >
                        <Plus className="h-4 w-4 mr-1" /> Add Stop Point
                      </Button>
                    </div>

                    {stopPoints.map((stopPoint, index) => (
                      <div key={index} className="flex gap-2 items-center">
                        <StopPointDropdown
                          value={stopPoint}
                          onChange={(value: any) => {
                            const updated = [...stopPoints];
                            updated[index] = value;
                            setStopPoints(updated);
                          }}
                          stopPoints={availableStopPoints}
                          placeholder="Search stop points"
                          isLoading={isLoadingStopPoints}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const updated = stopPoints.filter(
                              (_, i) => i !== index,
                            );
                            setStopPoints(updated);
                          }}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>

                  {/* Route Preview */}
                  {normalizedLoadingLocation && normalizedDropOffPoint && (
                    <div className="col-span-full">
                      <div className="space-y-4">
                        {isOptimizing && tripType === "national" && (
                          <div className="flex items-center gap-2 text-sm text-blue-600">
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                            Optimizing route...
                          </div>
                        )}
                        {/* <RoutePreviewMap
                          origin={normalizedLoadingLocation}
                          destination={normalizedDropOffPoint}
                          routeData={
                            tripType === "national" ? optimizedRoute : null
                          }
                          stopPoints={
                            tripType === "national"
                              ? getSelectedStopPointsData()
                              : []
                          }
                          driverLocation={
                            selectedDriverLocation
                              ? {
                                  lat: selectedDriverLocation.latitude,
                                  lng: selectedDriverLocation.longitude,
                                  name: `${selectedDriverLocation.driver.first_name} ${selectedDriverLocation.driver.surname}`,
                                }
                              : undefined
                          }
                        /> */}
                        <RoutePreviewMap
                          origin={loadingLocation}
                          destination={dropOffPoint}
                          routeData={
                            tripType === "national" ? optimizedRoute : null
                          }
                          stopPoints={getSelectedStopPointsData()}
                          driverLocation={normalizedDriverLocation || undefined}
                        />
                        {routeEtaDistance && (
                          <div className="grid grid-cols-3 gap-3 mt-3">
                            <div className="p-3 bg-blue-50 rounded-lg border border-blue-200 text-center">
                              <p className="text-xs font-medium text-blue-600 uppercase">
                                Distance
                              </p>
                              <p className="text-lg font-bold text-blue-900 mt-1">
                                {routeEtaDistance.distance}
                              </p>
                            </div>
                            <div className="p-3 bg-green-50 rounded-lg border border-green-200 text-center">
                              <p className="text-xs font-medium text-green-600 uppercase">
                                ETA
                              </p>
                              <p className="text-lg font-bold text-green-900 mt-1">
                                {routeEtaDistance.eta}
                              </p>
                            </div>
                            <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-center">
                              <p className="text-xs font-medium text-amber-600 uppercase">
                                Duration (w/ breaks)
                              </p>
                              <p className="text-lg font-bold text-amber-900 mt-1">
                                {routeEtaDistance.totalDurationWithBreaks ||
                                  routeEtaDistance.duration}
                              </p>
                            </div>
                          </div>
                        )}
                        {!routeEtaDistance &&
                          tripType === "local" &&
                          estimatedDistance > 0 && (
                            <div className="grid grid-cols-2 gap-3 mt-3">
                              <div className="p-3 bg-blue-50 rounded-lg border border-blue-200 text-center">
                                <p className="text-xs font-medium text-blue-600 uppercase">
                                  Trip KM
                                </p>
                                <p className="text-lg font-bold text-blue-900 mt-1">
                                  {estimatedDistance} km
                                </p>
                              </div>
                              {estimatedDuration && (
                                <div className="p-3 bg-green-50 rounded-lg border border-green-200 text-center">
                                  <p className="text-xs font-medium text-green-600 uppercase">
                                    ETA Trip Time
                                  </p>
                                  <p className="text-lg font-bold text-green-900 mt-1">
                                    {estimatedDuration}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}
                      </div>
                    </div>
                  )}

                  {/* Driver Assignments */}
                  <div className="space-y-4">
                    <div className="flex justify-between items-center">
                      <Label className="text-lg font-medium">
                        Driver Assignments
                      </Label>
                      <Button type="button" onClick={addDriver} size="sm">
                        <Plus className="h-4 w-4 mr-1" /> Add Driver
                      </Button>
                    </div>

                    {driverAssignments.map((driver, driverIndex) => (
                      <div key={driverIndex} className="mb-2">
                        <DriverDropdown
                          value={driver.id}
                          onChange={(value: any) =>
                            handleDriverChange(driverIndex, value)
                          }
                          drivers={availableDrivers}
                          placeholder="Select driver"
                          isCalculatingDistance={isCalculatingDistance}
                          vehicleTrackingData={vehicleTrackingData}
                        />
                      </div>
                    ))}
                  </div>

                  {/* Vehicle Selection */}
                  <div className="space-y-4">
                    <Label className="text-lg font-medium">
                      Vehicle Assignment
                    </Label>

                    {/* Vehicle Type Dropdown */}
                    <div className="space-y-2">
                      <Label
                        htmlFor="vehicleType"
                        className="text-sm font-medium text-slate-700"
                      >
                        Vehicle Type
                      </Label>
                      <Select
                        value={selectedVehicleType}
                        onValueChange={(value: any) => {
                          setSelectedVehicleType(value);
                          setSelectedVehicleId(""); // Reset vehicle selection when type changes
                        }}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select vehicle type" />
                        </SelectTrigger>
                        <SelectContent>
                          {vehicleTypeOptions.map((type) => (
                            <SelectItem key={type} value={type}>
                              {type}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Horse Dropdown - Vehicles only */}
                    <div className="space-y-2">
                      <Label
                        htmlFor="horse"
                        className="text-sm font-medium text-slate-700"
                      >
                        Select Horse
                      </Label>
                      <Select
                        value={selectedVehicleId}
                        onValueChange={setSelectedVehicleId}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select horse (vehicle)" />
                        </SelectTrigger>
                        <SelectContent>
                          {vehicles
                            .filter((v) => v.vehicle_available !== false)
                            .map((vehicle) => (
                              <SelectItem
                                key={vehicle.id}
                                value={vehicle.id.toString()}
                              >
                                {vehicle.registration_number
                                  ? vehicle.fleet_number
                                    ? `${vehicle.registration_number} - ${vehicle.fleet_number}`
                                    : vehicle.registration_number
                                  : "-"}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Trailer Dropdown - All except vehicles */}
                    <div className="space-y-2">
                      <Label
                        htmlFor="trailer"
                        className="text-sm font-medium text-slate-700"
                      >
                        Select Trailer
                      </Label>
                      <Select
                        value={selectedTrailerId}
                        onValueChange={setSelectedTrailerId}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select trailer" />
                        </SelectTrigger>
                        <SelectContent>
                          {trailer
                            // .filter(
                            //   (vehicle) => vehicle.vehicle_type !== "vehicle"
                            // )
                            .map((trailerItem, index) => (
                              <SelectItem
                                key={index}
                                value={trailerItem.id.toString()}
                              >
                                {trailerItem?.registration || "Unknown"} -{" "}
                                {trailerItem?.fleet_number || "N/A"}{" "}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Cost Calculation Section */}
                  <div className="space-y-6 p-6 from-slate-50 to-slate-100 rounded-xl border border-slate-200">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-slate-600 rounded-lg">
                        <TrendingUp className="h-5 w-5 text-white" />
                      </div>
                      <h3 className="text-xl font-semibold text-slate-800">
                        Trip Cost Estimation
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                      {/* Left Half - Input Fields and Stats */}
                      <div className="h-full flex flex-col justify-between space-y-6">
                        <div className="space-y-6">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="space-y-2">
                              <Label
                                htmlFor="fuelPrice"
                                className="text-sm font-medium text-slate-700"
                              >
                                Fuel Price per Liter
                              </Label>
                              <Input
                                value={fuelPricePerLiter}
                                onChange={(e) =>
                                  setFuelPricePerLiter(e.target.value)
                                }
                                placeholder="R 20.50"
                                type="number"
                                step="0.01"
                                className="border-slate-300 focus:border-slate-500"
                              />
                            </div>
                            <div className="space-y-2">
                              <Label
                                htmlFor="rate"
                                className="text-sm font-medium text-slate-700"
                              >
                                Rate
                              </Label>
                              <Input
                                value={rate}
                                onChange={(e) => setRate(e.target.value)}
                                placeholder="R 0.00"
                                type="number"
                                step="0.01"
                                className="border-slate-300 focus:border-slate-500"
                              />
                            </div>
                            <div className="space-y-2">
                              <Label
                                htmlFor="tripDays"
                                className="text-sm font-medium text-slate-700"
                              >
                                Trip Days
                              </Label>
                              <Input
                                value={tripDays}
                                onChange={(e) =>
                                  setTripDays(parseFloat(e.target.value) || 1)
                                }
                                placeholder="1"
                                type="number"
                                step="0.5"
                                min="0.5"
                                className="border-slate-300 focus:border-slate-500"
                              />
                            </div>
                          </div>

                          {/* Cost Display Cards */}
                          <div className="grid grid-cols-2 gap-3">
                            <div className="p-4 bg-white rounded-lg border border-slate-200 shadow-sm">
                              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                                Distance
                              </p>
                              <p className="text-2xl font-bold text-slate-800 mt-2">
                                {estimatedDistance}
                              </p>
                              <p className="text-xs text-slate-600">
                                kilometers
                              </p>
                            </div>
                            <div className="p-4 bg-white rounded-lg border border-slate-200 shadow-sm">
                              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                                CPK
                              </p>
                              <p className="text-2xl font-bold text-slate-800 mt-2">
                                R{approximatedCPK.toFixed(2)}
                              </p>
                              <p className="text-xs text-slate-600">per km</p>
                            </div>
                          </div>
                        </div>

                        {/* Total Cost - Bottom Aligned */}
                        <div className="p-6 from-slate-600 to-slate-700 rounded-xl shadow-lg">
                          <p className="text-sm font-medium text-slate-200 uppercase tracking-wide">
                            Total Estimated Cost
                          </p>
                          <p className="text-3xl font-bold text-white mt-2">
                            R{totalVehicleCost.toLocaleString()}
                          </p>
                          <p className="text-sm text-slate-300 mt-1">
                            All expenses included
                          </p>
                        </div>
                      </div>

                      {/* Right Half - Stylish Bar Chart */}
                      <div className="h-full flex flex-col">
                        <div className="flex items-center gap-3 mb-4">
                          <div className="p-2  from-blue-500 to-purple-600 rounded-lg">
                            <TrendingUp className="h-4 w-4 text-white" />
                          </div>
                          <h4 className="text-lg font-semibold  from-slate-800 to-slate-600 bg-clip-text text-transparent">
                            Cost Breakdown
                          </h4>
                        </div>
                        <div className="flex-1 w-full p-4  from-white to-slate-50 rounded-xl border border-slate-200 shadow-lg">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart
                              data={[
                                {
                                  name: "Fuel",
                                  value: approximateFuelCost,
                                  fill: "url(#fuelGradient)",
                                },
                                {
                                  name: "Vehicle",
                                  value: approximatedVehicleCost,
                                  fill: "url(#vehicleGradient)",
                                },
                                {
                                  name: "Driver",
                                  value: approximatedDriverCost,
                                  fill: "url(#driverGradient)",
                                },
                              ]}
                              margin={{
                                top: 20,
                                right: 30,
                                left: 40,
                                bottom: 20,
                              }}
                            >
                              <defs>
                                <linearGradient
                                  id="fuelGradient"
                                  x1="0"
                                  y1="0"
                                  x2="0"
                                  y2="1"
                                >
                                  <stop
                                    offset="0%"
                                    stopColor="#60a5fa"
                                    stopOpacity={0.9}
                                  />
                                  <stop
                                    offset="100%"
                                    stopColor="#3b82f6"
                                    stopOpacity={0.7}
                                  />
                                </linearGradient>
                                <linearGradient
                                  id="vehicleGradient"
                                  x1="0"
                                  y1="0"
                                  x2="0"
                                  y2="1"
                                >
                                  <stop
                                    offset="0%"
                                    stopColor="#34d399"
                                    stopOpacity={0.9}
                                  />
                                  <stop
                                    offset="100%"
                                    stopColor="#10b981"
                                    stopOpacity={0.7}
                                  />
                                </linearGradient>
                                <linearGradient
                                  id="driverGradient"
                                  x1="0"
                                  y1="0"
                                  x2="0"
                                  y2="1"
                                >
                                  <stop
                                    offset="0%"
                                    stopColor="#fbbf24"
                                    stopOpacity={0.9}
                                  />
                                  <stop
                                    offset="100%"
                                    stopColor="#f59e0b"
                                    stopOpacity={0.7}
                                  />
                                </linearGradient>
                              </defs>
                              <CartesianGrid
                                strokeDasharray="2 4"
                                stroke="#e2e8f0"
                                strokeOpacity={0.6}
                                vertical={false}
                              />
                              <XAxis
                                dataKey="name"
                                tick={{
                                  fontSize: 13,
                                  fill: "#475569",
                                  fontWeight: 500,
                                }}
                                axisLine={{ stroke: "#cbd5e1", strokeWidth: 2 }}
                                tickLine={{ stroke: "#cbd5e1" }}
                              />
                              <YAxis
                                tick={{
                                  fontSize: 12,
                                  fill: "#64748b",
                                  fontWeight: 500,
                                }}
                                axisLine={{ stroke: "#cbd5e1", strokeWidth: 2 }}
                                tickLine={{ stroke: "#cbd5e1" }}
                                tickFormatter={(value) =>
                                  `R${value.toLocaleString()}`
                                }
                              />
                              <Tooltip
                                formatter={(value, name) => [
                                  `R${value.toLocaleString()}`,
                                  `${name} Cost`,
                                ]}
                                labelStyle={{
                                  color: "#1e293b",
                                  fontWeight: 600,
                                  fontSize: "14px",
                                }}
                                contentStyle={{
                                  backgroundColor: "rgba(255, 255, 255, 0.95)",
                                  border: "none",
                                  borderRadius: "12px",
                                  boxShadow:
                                    "0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)",
                                  backdropFilter: "blur(10px)",
                                }}
                                cursor={{ fill: "rgba(59, 130, 246, 0.05)" }}
                              />
                              <Bar
                                dataKey="value"
                                radius={[8, 8, 0, 0]}
                                strokeWidth={2}
                                stroke="rgba(255, 255, 255, 0.3)"
                              />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>

                        {/* Legend */}
                        <div className="flex flex-wrap gap-3 justify-center">
                          <div className="flex items-center gap-2 px-3 py-1.5 bg-blue-50 rounded-full border border-blue-200">
                            <div className="w-3 h-3 rounded-full from-blue-400 to-blue-600"></div>
                            <span className="text-xs font-medium text-blue-700">
                              Fuel
                            </span>
                          </div>
                          <div className="flex items-center gap-2 px-3 py-1.5 bg-green-50 rounded-full border border-green-200">
                            <div className="w-3 h-3 rounded-full from-green-400 to-green-600"></div>
                            <span className="text-xs font-medium text-green-700">
                              Vehicle
                            </span>
                          </div>
                          <div className="flex items-center gap-2 px-3 py-1.5 bg-yellow-50 rounded-full border border-yellow-200">
                            <div className="w-3 h-3 rounded-full from-yellow-400 to-yellow-600"></div>
                            <span className="text-xs font-medium text-yellow-700">
                              Driver
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <Button
                    type="button"
                    onClick={handleCreateClick}
                    className="w-full"
                  >
                    Create Load
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="routing" className="space-y-6">
          <div className="space-y-6">
            {/* Route Optimization for All Loads */}
            <Card>
              <CardHeader>
                <CardTitle>Route Optimization Overview</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-gray-600 mb-4">
                  View and track optimized truck routes for all loads. Routes
                  are automatically optimized considering truck restrictions,
                  traffic conditions, and delivery schedules.
                </p>
              </CardContent>
            </Card>

            {/* Trip Routes Display */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              {loads
                .filter(
                  (trip) =>
                    !["delivered", "offloading"].includes(
                      trip.status?.toLowerCase(),
                    ),
                )
                .map((trip) => {
                  const assignments =
                    parseJsonField(trip.vehicleassignments) || [];
                  const pickupLocations =
                    parseJsonField(trip.pickuplocations) || [];
                  const dropoffLocations =
                    parseJsonField(trip.dropofflocations) || [];

                  return (
                    <div
                      key={trip.id}
                      className="bg-white rounded-xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow"
                    >
                      {/* Header */}
                      <div className="p-6 border-b border-slate-100">
                        <div className="flex items-center justify-between mb-4">
                          <div className="flex items-center gap-3">
                            <div className="p-2 bg-slate-100 rounded-lg">
                              <Route className="h-5 w-5 text-slate-600" />
                            </div>
                            <div>
                              <h3 className="font-semibold text-slate-900">
                                {trip.trip_id}
                              </h3>
                              <p className="text-sm text-slate-500">
                                {trip?.ordernumber}
                              </p>
                            </div>
                          </div>
                          <span
                            className={cn(
                              "px-3 py-1.5 rounded-full text-xs font-medium uppercase tracking-wide",
                              trip.status === "completed"
                                ? "bg-emerald-100 text-emerald-700"
                                : trip.status === "in-transit"
                                  ? "bg-blue-100 text-blue-700"
                                  : trip.status === "pending"
                                    ? "bg-amber-100 text-amber-700"
                                    : "bg-slate-100 text-slate-700",
                            )}
                          >
                            {trip.status || "pending"}
                          </span>
                        </div>

                        {/* Client & Commodity */}
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">
                              Client
                            </p>
                            <p className="text-sm font-medium text-slate-900">
                              {trip.clientdetails?.name || "N/A"}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">
                              Commodity
                            </p>
                            <p className="text-sm font-medium text-slate-900">
                              {trip.commodity || "N/A"}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Timeline */}
                      <div className="p-6 border-b border-slate-100">
                        <h4 className="text-sm font-semibold text-slate-900 mb-4">
                          Progress Timeline
                        </h4>
                        <div className="relative">
                          <div className="flex items-center justify-between mb-2">
                            {[
                              { label: "Created", completed: true },
                              {
                                label: "Assigned",
                                completed: assignments.length > 0,
                              },
                              {
                                label: "In Transit",
                                completed:
                                  trip.status === "in-transit" ||
                                  trip.status === "completed",
                              },
                              {
                                label: "Completed",
                                completed: trip.status === "completed",
                              },
                            ].map((step, index, array) => (
                              <div
                                key={step.label}
                                className="flex flex-col items-center relative"
                              >
                                <div
                                  className={cn(
                                    "w-8 h-8 rounded-full border-2 flex items-center justify-center text-xs font-medium transition-colors",
                                    step.completed
                                      ? "bg-slate-600 border-slate-600 text-white"
                                      : "bg-white border-slate-300 text-slate-400",
                                  )}
                                >
                                  {index + 1}
                                </div>
                                <span
                                  className={cn(
                                    "text-xs mt-2 font-medium",
                                    step.completed
                                      ? "text-slate-900"
                                      : "text-slate-400",
                                  )}
                                >
                                  {step.label}
                                </span>
                                {index < array.length - 1 && (
                                  <div
                                    className={cn(
                                      "absolute top-4 left-8 w-full h-0.5 -z-10",
                                      step.completed &&
                                        array[index + 1].completed
                                        ? "bg-slate-600"
                                        : "bg-slate-200",
                                    )}
                                    style={{ width: "calc(100% + 2rem)" }}
                                  />
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Locations */}
                      <div className="p-6 border-b border-slate-100">
                        <h4 className="text-sm font-semibold text-slate-900 mb-4">
                          Route Details
                        </h4>
                        <div className="space-y-3">
                          {pickupLocations.map((pickup: any, index: any) => (
                            <div
                              key={index}
                              className="flex items-start gap-3 p-3 bg-emerald-50 rounded-lg border border-emerald-200"
                            >
                              <div className="p-1.5 bg-emerald-100 rounded-full">
                                <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-1">
                                  <span className="text-xs font-medium text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                                    PICKUP
                                  </span>
                                </div>
                                <p className="text-sm font-medium text-slate-900 truncate">
                                  {pickup.location || pickup.address}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {pickup.scheduled_time
                                    ? new Date(
                                        pickup.scheduled_time,
                                      ).toLocaleString()
                                    : "Time TBD"}
                                </p>
                              </div>
                            </div>
                          ))}
                          {dropoffLocations.map((dropoff: any, index: any) => (
                            <div
                              key={index}
                              className="flex items-start gap-3 p-3 bg-red-50 rounded-lg border border-red-200"
                            >
                              <div className="p-1.5 bg-red-100 rounded-full">
                                <MapPin className="h-3.5 w-3.5 text-red-600" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-1">
                                  <span className="text-xs font-medium text-red-700 bg-red-100 px-2 py-0.5 rounded">
                                    DROP-OFF
                                  </span>
                                </div>
                                <p className="text-sm font-medium text-slate-900 truncate">
                                  {dropoff.location || dropoff.address}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {dropoff.scheduled_time
                                    ? new Date(
                                        dropoff.scheduled_time,
                                      ).toLocaleString()
                                    : "Time TBD"}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Assignments */}
                      <div className="p-6">
                        <h4 className="text-sm font-semibold text-slate-900 mb-4">
                          Assignments
                        </h4>
                        {assignments.length > 0 ? (
                          <div className="space-y-3">
                            {assignments.map((assignment: any, index: any) => (
                              <div
                                key={index}
                                className="p-4 bg-slate-50 rounded-lg border border-slate-200"
                              >
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                  <div>
                                    <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">
                                      Vehicle
                                    </p>
                                    <p className="text-sm font-medium text-slate-900">
                                      {assignment.vehicle?.name ||
                                        assignment.vehicle
                                          ?.registration_number ||
                                        "Unassigned"}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">
                                      Driver(s)
                                    </p>
                                    <div className="space-y-1">
                                      {assignment.drivers
                                        ?.filter((d: any) => d.name)
                                        .map((driver: any, dIndex: any) => (
                                          <p
                                            key={dIndex}
                                            className="text-sm font-medium text-slate-900"
                                          >
                                            {driver.name}
                                          </p>
                                        )) || (
                                        <p className="text-sm text-slate-500">
                                          Unassigned
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 text-center">
                            <p className="text-sm text-slate-500">
                              No assignments yet
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </TabsContent>
      </Tabs>

      <ClientAddressPopup
        isOpen={showAddressPopup}
        onClose={() => setShowAddressPopup(false)}
        client={selectedClient}
        onUseAsPickup={handleUseAsPickup}
        onUseAsDropoff={handleUseAsDropoff}
        onSkip={handleSkipAddress}
      />

      <Toast
        message={toast.message}
        type={toast.type}
        isVisible={toast.isVisible}
        onClose={hideToast}
      />

      <ClientLoadingLocationModal
        isOpen={showLoadingLocationModal}
        onClose={() => setShowLoadingLocationModal(false)}
        onSuccess={() => {
          fetchData(); // Refresh clients data after updating
          setShowLoadingLocationModal(false);
        }}
      />
    </div>
  );
}
