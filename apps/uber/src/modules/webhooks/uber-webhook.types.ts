export interface UberWebhookMeta {
  user_id?: string;
  resource_id: string; // Identificador da corrida (uberRequestId)
  status: string; // 'processing', 'accepted', 'arriving', 'in_progress', 'completed', 'driver_canceled', 'rider_canceled', 'no_drivers_available'
}

export interface UberWebhookPayload {
  event_id: string;
  event_time: number; // Unix timestamp em segundos
  event_type: string; // Ex: 'requests.status_changed'
  meta: UberWebhookMeta;
  resource_href?: string;
}

export interface WebhookProcessResult {
  success: boolean;
  duplicate: boolean;
  stale: boolean;
  rideId?: string;
  previousStatus?: string | null;
  newStatus?: string;
  message: string;
}
