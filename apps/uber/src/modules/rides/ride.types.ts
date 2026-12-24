import { RideStatus } from '@prisma/client';

export interface CreateRideDTO {
  accountId: string;
  productId: string;
  fareId: string;
  originAddress: string;
  originLat: number;
  originLng: number;
  destinationAddress: string;
  destinationLat: number;
  destinationLng: number;
  stops?: Array<{ address: string; lat?: number; lng?: number }>;
  paymentMethodId?: string;
  seatCount?: number;
  startNickname?: string;
  endNickname?: string;
  engineType?: 'V1' | 'V2';
  riderName?: string;
  riderPhone?: string;
  isForGuest?: boolean;
}

export interface RideResponseDTO {
  id: string;
  accountId: string;
  uberRequestId: string | null;
  status: RideStatus;
  providerStatus: string | null;
  productId: string | null;
  originAddress: string;
  originLat: number;
  originLng: number;
  destinationAddress: string;
  destinationLat: number;
  destinationLng: number;
  fareEstimate: string | null;
  currency: string;
  driverName: string | null;
  vehiclePlate: string | null;
  vehicleModel: string | null;
  etaMinutes: number | null;
  requestedAt: Date;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListRidesQuery {
  accountId?: string;
  status?: RideStatus;
  limit?: number;
  offset?: number;
}
