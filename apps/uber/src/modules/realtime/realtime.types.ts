import { RideStatus } from '@prisma/client';

export type RealtimeEventType =
  | 'ride.created'
  | 'ride.updated'
  | 'ride.status_changed'
  | 'ride.completed'
  | 'ride.cancelled'
  | 'ride.chat_message';

export interface RealtimeRidePayload {
  rideId: string;
  accountId: string;
  status: RideStatus;
  providerStatus: string | null;
  uberRequestId: string | null;
  etaMinutes?: number | null;
  driver?: {
    name?: string | null;
    rating?: number | null;
    pictureUrl?: string | null;
    tripsCount?: number | null;
    vehicleModel?: string | null;
    vehiclePlate?: string | null;
    vehicleColor?: string | null;
    securityPin?: string | null;
  } | null;
  vehicle?: {
    make?: string | null;
    model?: string | null;
    plate?: string | null;
    color?: string | null;
    pictureUrl?: string | null;
  } | null;
  location?: {
    latitude: number;
    longitude: number;
    bearing?: number;
  } | null;
  shareToken?: string | null;
  shareUrl?: string | null;
  chatMessage?: {
    text: string;
    isRider: boolean;
    timestamp: number;
    status?: string;
  };
  updatedAt: string;
}

export interface RealtimeEvent {
  type: RealtimeEventType;
  data: RealtimeRidePayload;
  timestamp: string;
}
