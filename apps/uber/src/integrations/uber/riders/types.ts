/**
 * Tipos e interfaces estritas para a Uber Riders API (v1.2).
 * Fonte oficial: https://developer.uber.com/docs/riders/references/api
 * Documento de referência: llms-txt-uber-riders.txt
 */

// -----------------------------------------------------------------------------
// 1. Perfil do Passageiro (GET /v1.2/me)
// Scope: profile
// -----------------------------------------------------------------------------
export interface UberUserProfile {
  rider_id: string;
  first_name: string;
  last_name: string;
  email: string;
  picture?: string;
  promo_code?: string;
  mobile_verified?: boolean;
}

// -----------------------------------------------------------------------------
// 2. Catálogo de Produtos (GET /v1.2/products & GET /v1.2/products/{product_id})
// Scope: profile ou request
// -----------------------------------------------------------------------------
export interface UberProduct {
  product_id: string;
  description: string;
  display_name: string;
  capacity: number;
  image: string;
  shared?: boolean;
  short_description?: string;
  upfront_fare_enabled?: boolean;
}

export interface UberProductsResponse {
  products: UberProduct[];
}

export interface UberProductsQuery {
  latitude: number;
  longitude: number;
}

// -----------------------------------------------------------------------------
// 3. Estimativas de Tempo / ETA (GET /v1.2/estimates/time)
// Scope: profile ou request
// -----------------------------------------------------------------------------
export interface UberTimeEstimate {
  product_id: string;
  display_name: string;
  estimate: number; // ETA em segundos
}

export interface UberTimeEstimatesResponse {
  times: UberTimeEstimate[];
}

export interface UberTimeEstimatesQuery {
  start_latitude: number;
  start_longitude: number;
  product_id?: string;
}

// -----------------------------------------------------------------------------
// 4. Estimativas de Preço (GET /v1.2/estimates/price)
// Scope: profile ou request
// -----------------------------------------------------------------------------
export interface UberPriceEstimate {
  product_id: string;
  currency_code: string;
  display_name: string;
  estimate: string; // Ex: "$15-20" ou "R$25-32"
  low_estimate: number | null;
  high_estimate: number | null;
  surge_multiplier: number;
  duration: number; // Duração estimada em segundos
  distance: number; // Distância estimada em milhas ou km
  fare_id?: string;
}

export interface UberPriceEstimatesResponse {
  prices: UberPriceEstimate[];
}

export interface UberPriceEstimatesQuery {
  start_latitude: number;
  start_longitude: number;
  end_latitude: number;
  end_longitude: number;
  seat_count?: number;
}

// -----------------------------------------------------------------------------
// 5. Cotação Oficial Upfront Fare (POST /v1.2/requests/estimate)
// Scope: request (privileged)
// -----------------------------------------------------------------------------
export interface UberFareEstimateRequestBody {
  product_id: string;
  start_latitude?: number;
  start_longitude?: number;
  start_place_id?: string;
  end_latitude?: number;
  end_longitude?: number;
  end_place_id?: string;
  seat_count?: number;
}

export interface UberFareDetail {
  value?: number;
  fare_id?: string;
  expires_at?: number; // Unix timestamp em segundos
  display?: string;
  currency_code?: string;
}

export interface UberTripEstimate {
  distance_estimate?: number;
  distance_unit?: string;
  duration_estimate?: number;
}

export interface UberFareEstimateResponse {
  fare_id?: string;
  product_id?: string;
  display_name?: string;
  expires_at?: number; // Unix timestamp em segundos
  display?: string;
  estimate?: string;
  formattedPrice?: string;
  price?: number;
  currency_code?: string;
  pickup_estimate?: number; // minutos até o embarque
  trip?: UberTripEstimate;
  surge_multiplier?: number;
  surge_confirmation_id?: string;
  surge_confirmation_href?: string;
  fare?: UberFareDetail;
}

// -----------------------------------------------------------------------------
// 6. Métodos de Pagamento (GET /v1.2/payment-methods)
// Scope: request
// -----------------------------------------------------------------------------
export interface UberPaymentMethod {
  payment_method_id: string;
  type: string; // "alipay", "apple_pay", "braintree", "credit_card", etc.
  description: string; // Ex: "***1234"
}

export interface UberPaymentMethodsResponse {
  payment_methods: UberPaymentMethod[];
  last_used?: string;
}

// -----------------------------------------------------------------------------
// 7. Solicitação e Gerenciamento de Corrida (POST, GET, DELETE /v1.2/requests)
// Scope: request
// -----------------------------------------------------------------------------
export interface UberCreateRideRequestBody {
  fare_id: string;
  product_id: string;
  start_latitude: number;
  start_longitude: number;
  end_latitude: number;
  end_longitude: number;
  start_place_id?: string;
  end_place_id?: string;
  start_nickname?: string;
  start_address?: string;
  end_nickname?: string;
  end_address?: string;
  payment_method_id?: string;
  seat_count?: number;
  surge_confirmation_id?: string;
  expense_code?: string;
  expense_memo?: string;
}

export interface UberDriverInfo {
  name?: string | null;
  rating?: number | null;
  picture_url?: string | null;
  phone_number?: string | null;
  sms_number?: string | null;
}

export interface UberVehicleInfo {
  make?: string | null;
  model?: string | null;
  license_plate?: string | null;
  color?: string | null;
  picture_url?: string | null;
}

export interface UberCoordinateLocation {
  latitude: number;
  longitude: number;
  bearing?: number;
}

export interface UberRideResponse {
  request_id: string;
  status: string; // 'processing', 'no_drivers_available', 'accepted', 'arriving', 'in_progress', 'driver_canceled', 'rider_canceled', 'completed'
  product_id?: string;
  vehicle?: UberVehicleInfo | null;
  driver?: UberDriverInfo | null;
  location?: UberCoordinateLocation | null;
  pickup?: UberCoordinateLocation | null;
  destination?: UberCoordinateLocation | null;
  eta?: number | null; // minutos até o embarque
  surge_multiplier?: number | null;
  shared?: boolean;
  share_token?: string | null;
  share_url?: string | null;
}

export interface UberRideDetailsResponse extends UberRideResponse {
  pickup?: UberCoordinateLocation | null;
  destination?: UberCoordinateLocation | null;
  waypoints?: Array<{
    latitude: number;
    longitude: number;
    type: string;
    title?: string;
    subtitle?: string;
    eta_in_seconds?: number;
  }>;
  polylines?: Array<{
    id?: string;
    polyline?: string;
    provider?: string;
  }>;
  pin_verification?: {
    pin?: string;
    type?: string;
  };
  status_message?: {
    title?: string;
    subtitle?: string;
    detail_mode?: string;
  };
  fare_string?: string;
  chat_thread_uuid?: string | null;
  client_uuid?: string | null;
  nearby_vehicles?: Array<{
    id?: string;
    latitude?: number;
    longitude?: number;
    bearing?: number;
    eta_string_short?: string;
  }>;
}

