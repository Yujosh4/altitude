'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  CalendarIcon,
  Clock,
  Fuel,
  MapPin,
  MessageSquare,
  Package,
  Plane,
  PlaneTakeoff,
  Star,
  Users,
} from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { parseAsInteger, parseAsString, useQueryState } from 'nuqs';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { getUserFlightsAction } from '@/actions/infiniteflight/get-user-flights';
import { createPirepAction } from '@/actions/pireps/create-pirep';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { MAX_CARGO_KG, MAX_FUEL_KG, MAX_PASSENGERS } from '@/lib/constants';
import {
  type ActionErrorResponse,
  extractActionErrorMessage,
} from '@/lib/error-handler';
import { cn } from '@/lib/utils';

const pirepFormSchema = z.object({
  flightNumber: z
    .string()
    .min(3, 'Flight number must be at least 3 characters.'),
  date: z.date().refine((date) => {
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(23, 59, 59, 999);

    return date <= tomorrow;
  }, 'Flight date cannot be more than one day in the future'),
  departureIcao: z
    .string()
    .length(4, 'ICAO code must be exactly 4 letters.')
    .regex(/^[A-Z]{4}$/, 'ICAO code must contain only uppercase letters.'),
  arrivalIcao: z
    .string()
    .length(4, 'ICAO code must be exactly 4 letters.')
    .regex(/^[A-Z]{4}$/, 'ICAO code must contain only uppercase letters.'),
  flightTimeHours: z.union([z.number().min(0), z.nan()]),
  flightTimeMinutes: z.union([z.number().min(0).max(59), z.nan()]),
  aircraftId: z.string().min(1, 'Please select an aircraft.'),
  cargo: z.union([z.number().min(0), z.nan()]),
  fuelBurned: z.union([z.number().min(0), z.nan()]),
  passengers: z.union([z.number().min(0), z.nan()]),
  multiplierId: z.string().optional(),
  comments: z.string().optional(),
});

type PirepFormValues = z.infer<typeof pirepFormSchema>;

interface PirepFormProps {
  aircraft: { id: string; name: string; livery: string }[];
  multipliers: { id: string; name: string; value: number }[];
  maxFlightHours: number | null;
}

interface ACARSFlight {
  id: string;
  created: string;
  aircraftId: string;
  liveryId: string | null;
  aircraftName: string | null;
  liveryName: string | null;
  callsign: string;
  server: string;
  totalTime: number;
  fuelUsedKg: number | null;
  landingCount: number;
  originAirport: string | null;
  destinationAirport: string | null;
}

function formatFlightDuration(totalMinutes: number) {
  const totalSeconds = Math.round(totalMinutes * 60);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return `${hours}h ${minutes}m ${seconds}s`;
}

export function PirepForm({ aircraft, multipliers }: PirepFormProps) {
  const [flightNumber] = useQueryState('flightNumber', parseAsString);
  const [departureIcao] = useQueryState('departureIcao', parseAsString);
  const [arrivalIcao] = useQueryState('arrivalIcao', parseAsString);
  const [flightTimeHours] = useQueryState('flightTimeHours', parseAsInteger);
  const [flightTimeMinutes] = useQueryState(
    'flightTimeMinutes',
    parseAsInteger
  );
  const [aircraftId] = useQueryState('aircraftId', parseAsString);

  const [acarsOpen, setAcarsOpen] = useState(false);
  const [flights, setFlights] = useState<ACARSFlight[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [hasMoreFlights, setHasMoreFlights] = useState(false);
  const [hasLoadedFlights, setHasLoadedFlights] = useState(false);

  const form = useForm<PirepFormValues>({
    resolver: zodResolver(pirepFormSchema),
    defaultValues: {
      flightNumber: '',
      departureIcao: '',
      arrivalIcao: '',
      flightTimeHours: Number.NaN,
      flightTimeMinutes: Number.NaN,
      cargo: Number.NaN,
      fuelBurned: Number.NaN,
      passengers: Number.NaN,
      comments: '',
    },
  });

  useEffect(() => {
    if (flightNumber) {
      form.setValue('flightNumber', flightNumber);
    }
    if (departureIcao) {
      form.setValue('departureIcao', departureIcao);
    }
    if (arrivalIcao) {
      form.setValue('arrivalIcao', arrivalIcao);
    }
    if (flightTimeHours !== null) {
      form.setValue('flightTimeHours', flightTimeHours);
    }
    if (flightTimeMinutes !== null) {
      form.setValue('flightTimeMinutes', flightTimeMinutes);
    }
    if (aircraftId) {
      form.setValue('aircraftId', aircraftId);
    }

    if (!form.getValues('date')) {
      form.setValue('date', new Date());
    }
  }, [
    flightNumber,
    departureIcao,
    arrivalIcao,
    flightTimeHours,
    flightTimeMinutes,
    aircraftId,
    form,
  ]);

  const { execute: loadFlights, isPending: isLoadingFlights } = useAction(
    getUserFlightsAction,
    {
      onSuccess: ({ data }) => {
        if (data?.data && Array.isArray(data.data)) {
          if (data.pageIndex === 1) {
            setFlights(data.data);
          } else {
            setFlights((previousFlights) => [...previousFlights, ...data.data]);
          }

          setCurrentPage(data.pageIndex);
          setHasMoreFlights(data.hasNextPage);
          setHasLoadedFlights(true);
        } else {
          setFlights([]);
          setHasMoreFlights(false);
          setHasLoadedFlights(true);
        }
      },
      onError: (errorResponse) => {
        const errorMessage = extractActionErrorMessage(
          errorResponse as ActionErrorResponse,
          'Failed to load Infinite Flight history'
        );

        setHasLoadedFlights(true);
        toast.error(errorMessage);
      },
    }
  );

  function selectFlightForPirep(flight: ACARSFlight) {
    const departure = flight.originAirport?.trim().toUpperCase() ?? '';
    const arrival = flight.destinationAirport?.trim().toUpperCase() ?? '';

    if (/^[A-Z]{4}$/.test(departure)) {
      form.setValue('departureIcao', departure, {
        shouldValidate: true,
        shouldDirty: true,
      });
    } else {
      toast.warning('Departure airport could not be filled automatically.');
    }

    if (/^[A-Z]{4}$/.test(arrival)) {
      form.setValue('arrivalIcao', arrival, {
        shouldValidate: true,
        shouldDirty: true,
      });
    } else {
      toast.warning('Arrival airport could not be filled automatically.');
    }

    const flightDate = new Date(flight.created);

    if (!Number.isNaN(flightDate.getTime())) {
      form.setValue('date', flightDate, {
        shouldValidate: true,
        shouldDirty: true,
      });
    }

    if (Number.isFinite(flight.totalTime) && flight.totalTime >= 0) {
      const totalMinutes = Math.round(flight.totalTime);

      form.setValue('flightTimeHours', Math.floor(totalMinutes / 60), {
        shouldValidate: true,
        shouldDirty: true,
      });

      form.setValue('flightTimeMinutes', totalMinutes % 60, {
        shouldValidate: true,
        shouldDirty: true,
      });
    }

    if (flight.callsign?.trim()) {
      form.setValue('flightNumber', flight.callsign.trim().toUpperCase(), {
        shouldValidate: true,
        shouldDirty: true,
      });
    }

    if (
      flight.fuelUsedKg !== null &&
      Number.isFinite(flight.fuelUsedKg) &&
      flight.fuelUsedKg >= 0 &&
      flight.fuelUsedKg <= MAX_FUEL_KG
    ) {
      form.setValue('fuelBurned', Math.round(flight.fuelUsedKg), {
        shouldValidate: true,
        shouldDirty: true,
      });
    } else {
      toast.warning(
        'Fuel used could not be filled automatically. Please enter it manually.'
      );
    }

    const normalize = (value: string | null | undefined) =>
      value?.trim().toLowerCase() ?? '';

    const matchingAircraft = aircraft.find(
      (item) =>
        normalize(item.name) === normalize(flight.aircraftName) &&
        normalize(item.livery) === normalize(flight.liveryName)
    );

    if (matchingAircraft) {
      form.setValue('aircraftId', matchingAircraft.id, {
        shouldValidate: true,
        shouldDirty: true,
      });
    }

    setAcarsOpen(false);

    if (matchingAircraft) {
      toast.success(
        'Flight information loaded. Please review the details before submitting.'
      );
    } else {
      toast.success(
        'Flight information loaded. Please select the correct USAF68 aircraft manually.'
      );
    }
  }

  function openACARS() {
    setAcarsOpen(true);
    setCurrentPage(1);
    setHasMoreFlights(false);
    setHasLoadedFlights(false);
    setFlights([]);
    loadFlights({ page: 1 });
  }

  const { execute, isPending } = useAction(createPirepAction, {
    onSuccess: ({ data }) => {
      if (data?.success) {
        toast.success(data.message ?? 'PIREP created successfully!');
        form.reset();
        return;
      }
      if (data?.error) {
        toast.error(String(data.error));
        return;
      }
      toast.success('PIREP created successfully!');
      form.reset();
    },
    onError: (errorResponse) => {
      const errorMessage = extractActionErrorMessage(
        errorResponse as ActionErrorResponse,
        'Failed to create PIREP'
      );
      toast.error(errorMessage);
    },
  });

  function onSubmit(data: PirepFormValues) {
    if (
      Number.isNaN(data.flightTimeHours) ||
      Number.isNaN(data.flightTimeMinutes)
    ) {
      toast.error('Please enter flight time (hours and minutes)');
      return;
    }

    const hoursValue = Number.isNaN(data.flightTimeHours)
      ? 0
      : data.flightTimeHours;
    const minutesValue = Number.isNaN(data.flightTimeMinutes)
      ? 0
      : data.flightTimeMinutes;
    const totalFlightTimeMinutes = hoursValue * 60 + minutesValue;

    execute({
      flightNumber: data.flightNumber,
      date: data.date,
      departureIcao: data.departureIcao,
      arrivalIcao: data.arrivalIcao,
      flightTime: totalFlightTimeMinutes,
      cargo: Number.isNaN(data.cargo) ? 0 : data.cargo,
      fuelBurned: Number.isNaN(data.fuelBurned) ? 0 : data.fuelBurned,
      passengers: Number.isNaN(data.passengers) ? 0 : data.passengers,
      multiplierId:
        data.multiplierId === 'none' ? undefined : data.multiplierId,
      aircraftId: data.aircraftId,
      comments: data.comments,
    });
  }

  const commentsValue = form.watch('comments') || '';

  return (
    <>
      {/* USAF68 ACARS access */}
      <div className="mb-6">
        <Button
          type="button"
          variant="outline"
          onClick={openACARS}
          disabled={isLoadingFlights}
          className="border-slate-600 bg-slate-900 text-slate-100 hover:border-sky-500 hover:bg-slate-800 hover:text-white"
        >
          <Plane className="mr-2 h-4 w-4 text-sky-400" />
          {isLoadingFlights
            ? 'ACCESSING FLIGHT RECORDS...'
            : 'USAF68 // MISSION RECORDS'}
        </Button>
      </div>

      {/* USAF68 Mission Flight Records */}
      <Dialog open={acarsOpen} onOpenChange={setAcarsOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto border-slate-700 bg-slate-950 text-slate-100 sm:max-w-3xl">
          <DialogHeader className="border-b border-slate-800 pb-4">
            <div className="mb-2 flex items-center gap-2">
              <div className="h-2 w-2 rounded-full bg-emerald-500" />
              <span className="font-mono text-xs tracking-[0.2em] text-emerald-400">
                USAF68 // FLIGHT OPERATIONS
              </span>
            </div>

            <DialogTitle className="font-mono text-xl font-bold tracking-wide text-slate-100">
              MISSION FLIGHT RECORDS
            </DialogTitle>

            <DialogDescription className="text-sm text-slate-400">
              Select a flight record to automatically fill your PIREP form.
              Review all information before submitting.
            </DialogDescription>
          </DialogHeader>

          {!hasLoadedFlights && isLoadingFlights ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <Plane className="h-7 w-7 animate-pulse text-sky-400" />
              <p className="font-mono text-sm tracking-wider text-slate-300">
                RETRIEVING MISSION RECORDS...
              </p>
              <p className="text-xs text-slate-500">
                Connecting to Infinite Flight data
              </p>
            </div>
          ) : hasLoadedFlights && flights.length === 0 ? (
            <div className="rounded-md border border-slate-800 bg-slate-900/70 px-4 py-10 text-center">
              <Plane className="mx-auto mb-3 h-7 w-7 text-slate-500" />
              <p className="font-mono text-sm tracking-wider text-slate-300">
                NO FLIGHT RECORDS FOUND
              </p>
              <p className="mt-2 text-xs text-slate-500">
                Verify that your Infinite Flight account is linked and that
                completed flights are available.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <span className="font-mono text-xs tracking-widest text-slate-400">
                  FLIGHT RECORD DATABASE
                </span>
                <span className="font-mono text-xs text-emerald-400">
                  {flights.length} RECORD{flights.length === 1 ? '' : 'S'}{' '}
                  LOADED
                </span>
              </div>

              {flights.map((flight, index) => (
                <div
                  key={flight.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Select flight ${flight.originAirport || 'unknown'} to ${flight.destinationAirport || 'unknown'}`}
                  onClick={() => selectFlightForPirep(flight)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      selectFlightForPirep(flight);
                    }
                  }}
                  className="cursor-pointer overflow-hidden rounded-md border border-slate-700 bg-slate-900/80 transition-colors hover:border-sky-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700 bg-slate-800/70 px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-sm border border-sky-900 bg-sky-950/70">
                        <Plane className="h-4 w-4 text-sky-400" />
                      </div>

                      <div>
                        <p className="font-mono text-xs tracking-widest text-slate-500">
                          FLIGHT RECORD {String(index + 1).padStart(3, '0')}
                        </p>
                        <p className="text-base font-bold tracking-wide text-slate-100">
                          {flight.originAirport || 'UNKNOWN'}{' '}
                          <span className="text-sky-400">→</span>{' '}
                          {flight.destinationAirport || 'UNKNOWN'}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-sm border border-slate-600 bg-slate-950 px-3 py-1.5">
                      <p className="font-mono text-[10px] tracking-widest text-slate-500">
                        CALLSIGN
                      </p>
                      <p className="font-mono text-sm font-semibold text-amber-300">
                        {flight.callsign || 'UNASSIGNED'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-px bg-slate-800 sm:grid-cols-2">
                    <div className="bg-slate-900 px-4 py-3">
                      <p className="mb-1 font-mono text-[10px] tracking-widest text-slate-500">
                        AIRCRAFT TYPE
                      </p>
                      <p className="text-sm font-medium text-slate-200">
                        {flight.aircraftName || 'Aircraft unavailable'}
                      </p>
                    </div>

                    <div className="bg-slate-900 px-4 py-3">
                      <p className="mb-1 font-mono text-[10px] tracking-widest text-slate-500">
                        LIVERY
                      </p>
                      <p className="text-sm font-medium text-slate-200">
                        {flight.liveryName || 'Livery unavailable'}
                      </p>
                    </div>

                    <div className="bg-slate-900 px-4 py-3">
                      <p className="mb-1 font-mono text-[10px] tracking-widest text-slate-500">
                        MISSION DURATION
                      </p>
                      <p className="font-mono text-sm font-semibold text-emerald-400">
                        {formatFlightDuration(flight.totalTime)}
                      </p>
                    </div>

                    <div className="bg-slate-900 px-4 py-3">
                      <p className="mb-1 font-mono text-[10px] tracking-widest text-slate-500">
                        LANDINGS
                      </p>
                      <p className="font-mono text-sm font-semibold text-slate-200">
                        {flight.landingCount}
                      </p>
                    </div>

                    <div className="bg-slate-900 px-4 py-3">
                      <p className="mb-1 font-mono text-[10px] tracking-widest text-slate-500">
                        MISSION DATE
                      </p>
                      <p className="text-sm font-medium text-slate-200">
                        {new Date(flight.created).toLocaleString()}
                      </p>
                    </div>

                    <div className="bg-slate-900 px-4 py-3">
                      <p className="mb-1 font-mono text-[10px] tracking-widest text-slate-500">
                        OPERATIONS SERVER
                      </p>
                      <p className="text-sm font-medium text-slate-200">
                        {flight.server}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-700 bg-slate-950/70 px-4 py-2">
                    <span className="font-mono text-[10px] tracking-widest text-slate-500">
                      USAF68 // ACARS
                    </span>
                    <span className="font-mono text-[10px] tracking-widest text-sky-400">
                      SELECT TO AUTOFILL →
                    </span>
                  </div>
                </div>
              ))}

              {hasMoreFlights && (
                <div className="flex justify-center border-t border-slate-800 pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => loadFlights({ page: currentPage + 1 })}
                    disabled={isLoadingFlights}
                    className="border-slate-600 bg-slate-900 font-mono text-xs tracking-wider text-slate-200 hover:border-sky-500 hover:bg-slate-800 hover:text-white"
                  >
                    {isLoadingFlights
                      ? 'RETRIEVING RECORDS...'
                      : 'LOAD ADDITIONAL RECORDS'}
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Form {...form}>
        <form
          className="space-y-8 text-foreground"
          onSubmit={form.handleSubmit(onSubmit)}
        >
          <div className="grid grid-cols-1 gap-x-8 gap-y-8 md:grid-cols-2">
            <FormField
              control={form.control}
              name="flightNumber"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center">
                    <Plane className="h-4 w-4" />
                    Flight Number *
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="AF2"
                      {...field}
                      maxLength={10}
                      onChange={(e) => {
                        const value = e.target.value.toUpperCase();
                        field.onChange(value);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem className="flex flex-col">
                  <FormLabel className="flex items-center">
                    <CalendarIcon className="h-4 w-4" />
                    Date *
                  </FormLabel>
                  <Popover>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <Button
                          className={cn(
                            'pl-3 text-left font-normal',
                            !field.value && 'text-muted-foreground'
                          )}
                          variant={'outline'}
                        >
                          {field.value ? (
                            new Date(field.value).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                            })
                          ) : (
                            <span>Pick a date</span>
                          )}
                          <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                        </Button>
                      </FormControl>
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      className="w-auto border-0 p-0"
                    >
                      <Calendar
                        mode="single"
                        onSelect={field.onChange}
                        selected={field.value}
                        disabled={(date) => {
                          const now = new Date();
                          const tomorrow = new Date(now);
                          tomorrow.setDate(tomorrow.getDate() + 1);
                          tomorrow.setHours(23, 59, 59, 999);
                          return date > tomorrow;
                        }}
                      />
                    </PopoverContent>
                  </Popover>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="departureIcao"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center">
                    <MapPin className="h-4 w-4" />
                    Departure ICAO *
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="LFPG"
                      {...field}
                      maxLength={4}
                      onChange={(e) => {
                        const value = e.target.value
                          .replace(/[^A-Za-z]/g, '')
                          .toUpperCase();
                        field.onChange(value);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="arrivalIcao"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center">
                    <MapPin className="h-4 w-4" />
                    Arrival ICAO *
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="KJFK"
                      {...field}
                      maxLength={4}
                      onChange={(e) => {
                        const value = e.target.value
                          .replace(/[^A-Za-z]/g, '')
                          .toUpperCase();
                        field.onChange(value);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="flightTimeHours"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center">
                    <Clock className="h-4 w-4" />
                    Flight Time (Hours) *
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="11"
                      type="text"
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={
                        field.value === undefined ||
                        field.value === null ||
                        Number.isNaN(field.value as number)
                          ? ''
                          : (field.value as number)
                      }
                      onKeyDown={(e) => {
                        if (
                          e.key === '-' ||
                          e.key === '+' ||
                          e.key === 'e' ||
                          e.key === '.'
                        ) {
                          e.preventDefault();
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '') {
                          field.onChange(Number.NaN);
                          return;
                        }
                        const value = val.replace(/[^0-9]/g, '');
                        if (value.length <= 2) {
                          field.onChange(value ? Number(value) : Number.NaN);
                        }
                      }}
                      maxLength={2}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="flightTimeMinutes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center">
                    <Clock className="h-4 w-4" />
                    Flight Time (Minutes) *
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="34"
                      type="text"
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={
                        field.value === undefined ||
                        field.value === null ||
                        Number.isNaN(field.value as number)
                          ? ''
                          : (field.value as number)
                      }
                      onKeyDown={(e) => {
                        if (
                          e.key === '-' ||
                          e.key === '+' ||
                          e.key === 'e' ||
                          e.key === '.'
                        ) {
                          e.preventDefault();
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '') {
                          field.onChange(Number.NaN);
                          return;
                        }
                        let value = val.replace(/[^0-9]/g, '');
                        if (value) {
                          value = Math.min(Number(value), 59).toString();
                          field.onChange(Number(value));
                        } else {
                          field.onChange(Number.NaN);
                        }
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="aircraftId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center">
                    <PlaneTakeoff className="h-4 w-4" />
                    Aircraft *
                  </FormLabel>
                  <Select
                    value={field.value || ''}
                    onValueChange={field.onChange}
                    key={field.value || 'empty'}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select an aircraft" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {aircraft.map((ac) => (
                        <SelectItem key={ac.id} value={ac.id}>
                          {ac.name} ({ac.livery})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="multiplierId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center">
                    <Star className="h-4 w-4" />
                    Multiplier
                  </FormLabel>
                  <Select
                    value={field.value || ''}
                    onValueChange={field.onChange}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select a multiplier" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {multipliers.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name} ({m.value}x)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="cargo"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center">
                    <Package className="h-4 w-4" />
                    Cargo (kg)
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="2000"
                      type="text"
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={
                        field.value === undefined ||
                        field.value === null ||
                        Number.isNaN(field.value as number)
                          ? ''
                          : (field.value as number)
                      }
                      onKeyDown={(e) => {
                        if (
                          e.key === '-' ||
                          e.key === '+' ||
                          e.key === 'e' ||
                          e.key === '.'
                        ) {
                          e.preventDefault();
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '') {
                          field.onChange(Number.NaN);
                          return;
                        }
                        let value = val.replace(/[^0-9]/g, '');
                        if (value) {
                          value = Math.min(
                            Number(value),
                            MAX_CARGO_KG
                          ).toString();
                          field.onChange(Number(value));
                        } else {
                          field.onChange(Number.NaN);
                        }
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="fuelBurned"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center">
                    <Fuel className="h-4 w-4" />
                    Fuel Used (kg)
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="8000"
                      type="text"
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={
                        field.value === undefined ||
                        field.value === null ||
                        Number.isNaN(field.value as number)
                          ? ''
                          : (field.value as number)
                      }
                      onKeyDown={(e) => {
                        if (
                          e.key === '-' ||
                          e.key === '+' ||
                          e.key === 'e' ||
                          e.key === '.'
                        ) {
                          e.preventDefault();
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '') {
                          field.onChange(Number.NaN);
                          return;
                        }
                        let value = val.replace(/[^0-9]/g, '');
                        if (value) {
                          value = Math.min(
                            Number(value),
                            MAX_FUEL_KG
                          ).toString();
                          field.onChange(Number(value));
                        } else {
                          field.onChange(Number.NaN);
                        }
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="passengers"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center">
                    <Users className="h-4 w-4" />
                    Passengers
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="150"
                      type="text"
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={
                        field.value === undefined ||
                        field.value === null ||
                        Number.isNaN(field.value as number)
                          ? ''
                          : (field.value as number)
                      }
                      onKeyDown={(e) => {
                        if (
                          e.key === '-' ||
                          e.key === '+' ||
                          e.key === 'e' ||
                          e.key === '.'
                        ) {
                          e.preventDefault();
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '') {
                          field.onChange(Number.NaN);
                          return;
                        }
                        let value = val.replace(/[^0-9]/g, '');
                        if (value) {
                          value = Math.min(
                            Number(value),
                            MAX_PASSENGERS
                          ).toString();
                          field.onChange(Number(value));
                        } else {
                          field.onChange(Number.NaN);
                        }
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="comments"
              render={({ field }) => (
                <FormItem className="md:col-span-2">
                  <div className="flex items-center justify-between">
                    <FormLabel className="flex items-center">
                      <MessageSquare className="mr-1 h-4 w-4" />
                      Comments
                    </FormLabel>
                    <span className="text-xs text-muted-foreground">
                      {commentsValue.length} / 200
                    </span>
                  </div>
                  <FormControl>
                    <Textarea
                      className="h-24 resize-none"
                      placeholder="Any comments about the flight..."
                      {...field}
                      maxLength={200}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <Button disabled={isPending} type="submit">
            {isPending ? 'Submitting...' : 'Submit PIREP'}
          </Button>
        </form>
      </Form>
    </>
  );
}
