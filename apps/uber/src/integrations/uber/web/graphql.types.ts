// ==============================================================================
// UBER WEB GRAPHQL & REST TYPES
// Type-safe definitions for m.uber.com/go/graphql and www.uber.com/api
// ==============================================================================

export interface InputCoordinate {
  latitude: number;
  longitude: number;
}

export interface InputDestination {
  coordinate: InputCoordinate;
  addressLine1?: string;
  addressLine2?: string;
  id?: string;
  provider?: string;
  source?: string;
}

export interface InputOrigin {
  location: {
    coordinate: InputCoordinate;
    addressLine1?: string;
    addressLine2?: string;
    id?: string;
    provider?: string;
    source?: string;
  };
  rendezvous?: {
    coordinate: InputCoordinate;
    addressLine1?: string;
    addressLine2?: string;
    id?: string;
    nickname?: string;
    provider?: string;
  };
  rendezvousDetail?: {
    shouldGeneratePickupDispatchPin?: boolean;
    zoneID?: string;
  };
}

export interface InputVehicleView {
  id: number;
  description?: string;
  is3p?: boolean;
}

export interface InputTripPayment {
  paymentProfileUUID?: string;
  profileTokenType?: string;
  profileType?: string;
  profileUUID: string; // Obrigatório pelo schema GraphQL da Uber: String!
  useCredits?: boolean;
  checkoutActionResult?: any;
  choseToCashDefer?: boolean;
  paymentMethodDisplayName?: string | null;
  expenseInfoCode?: string | null;
  expenseInfoMemo?: string | null;
  extraPaymentData?: any;
  policyUUID?: string | null;
}

// ------------------------------------------------------------------------------
// PRODUCTS QUERY
// ------------------------------------------------------------------------------
export interface ProductsVariables {
  pickup: InputCoordinate;
  destinations: InputCoordinate[];
  includeRecommended?: boolean;
  isRiderCurrentUser?: boolean;
  payment?: {
    uberCashToggleOn?: boolean;
    paymentProfileUUID?: string;
    profileType?: string;
    profileUUID?: string;
  };
  paymentProfileUUID?: string;
  profileType?: string;
  profileUUID?: string;
  isHcv?: boolean;
  capacity?: number;
}

export interface InputBounceGuest {
  id?: string;
  firstName?: string;
  lastName?: string;
  phoneNumber?: string;
}

export interface WebProductFare {
  capacity?: number;
  discountPrimary?: string | null;
  fare: string;
  fareAmountE5?: number;
  hasPromo?: boolean;
  hasRidePass?: boolean;
  meta?: string;
  preAdjustmentValue?: string | null;
  currencyCode?: string;
  expiresAt?: number | null;
  uuid?: string | null;
  fareSessionUUID?: string | null;
  packageVariantUUID?: string | null;
  fareFlowUUID?: string | null;
  signature?: {
    signature: string;
    version: string;
    expiresAt?: number;
    issuedAt?: number;
  } | null;
}

export interface WebProductItem {
  id: string;
  displayName?: string;
  title?: string;
  description?: string;
  detailedDescription?: string;
  fares?: WebProductFare[];
  fare?: WebProductFare | null;
  estimatedTripTime?: number | null;
  etaInMin?: number | null;
  etaStringShort?: string | null;
  capacity?: number | null;
  vehicleViewId?: number;
  vehicleViewUuid?: string;
  productUuid?: string;
  productClassificationTypeName?: string;
  productImageUrl?: string;
}

export interface WebProductTier {
  title?: string;
  products: WebProductItem[];
}

export interface ProductsResponseData {
  products?: {
    currencyCode?: string;
    tiers?: WebProductTier[];
    meta?: string;
    defaultVVID?: number | null;
  };
}

// ------------------------------------------------------------------------------
// TRIP REQUEST MUTATION
// ------------------------------------------------------------------------------
export interface TripRequestVariables {
  type?: string;
  capacity?: number;
  origin: InputOrigin;
  destinations: InputDestination[];
  vehicleView: InputVehicleView;
  payment: InputTripPayment;
  guest?: InputBounceGuest;
  meta?: string;
  locationSource?: string;
  waypointSpecs?: any[];
  attribution?: {
    sourceURL?: string;
    utmParameters?: Record<string, unknown>;
  };
  tippingSpec?: {
    amount?: {
      amountE5?: number;
      currencyCode?: string;
    };
  };
}

export interface WebTripPayload {
  uuid: string;
  status?: string;
  clientStatus?: string;
  vehicleViewId?: number;
  destination?: {
    latitude: number;
    longitude: number;
    title?: string;
    subtitle?: string;
  };
  pickup?: {
    latitude: number;
    longitude: number;
    title?: string;
    subtitle?: string;
  };
  driver?: {
    name?: string;
    rating?: number;
    pictureUrl?: string;
    mobileCountryCode?: string;
    mobile?: string;
    status?: string;
    uuid?: string;
    voice?: string;
    regulatoryLicenseDisplayString?: string;
  };
  vehicle?: {
    id?: string;
    make?: string;
    model?: string;
    licensePlate?: string;
    pictureUrl?: string;
    mapImageUrl?: string;
    colorTranslatedName?: string;
    description?: string;
    etaStringShort?: string;
    bearing?: number;
    coordinate?: {
      latitude: number;
      longitude: number;
    };
  };
  location?: {
    latitude: number;
    longitude: number;
    bearing?: number;
  };
  eta?: number;
  etaStringShort?: string;
  etaToDestination?: number;
  fareString?: string;
  cancelable?: boolean;
  paymentProfileUUID?: string;
  shareToken?: string;
  clientUUID?: string;
  chat?: {
    participantServiceType?: string;
    threadUUID?: string;
  };
  pinVerification?: {
    pin?: string;
    type?: string;
  };
  polylines?: Array<{
    id?: string;
    polyline?: string;
    provider?: string;
  }>;
  statusMessage?: {
    title?: string;
    subtitle?: string;
    detailMode?: string;
  };
  waypoints?: Array<{
    id?: string;
    title?: string;
    subtitle?: string;
    type?: string;
    coordinate?: {
      latitude: number;
      longitude: number;
    };
    etaInSeconds?: number;
  }>;
}

export interface RVWebCommonTripRequest {
  uuid?: string;
  errorCode?: string | null;
  errorKey?: string | null;
  riderHasCompletedTrips?: boolean;
  checkoutActionParameters?: unknown;
  plusOne?: unknown;
  trip?: WebTripPayload;
}

export interface TripRequestResponseData {
  tripRequest?: RVWebCommonTripRequest;
}

// ------------------------------------------------------------------------------
// GET STATUS QUERY
// ------------------------------------------------------------------------------
export interface GetStatusVariables {
  latitude: number;
  longitude: number;
  share?: unknown;
  targetProductType?: string;
}

export interface WebNearbyVehiclePayload {
  id?: string;
  bearing?: number;
  coordinate?: {
    latitude: number;
    longitude: number;
  };
  etaInMin?: number;
  etaStringShort?: string;
  mapImageUrl?: string;
}

export interface GetStatusResponseData {
  status?: {
    clientStatus?: string;
    trip?: WebTripPayload;
    trips?: WebTripPayload[];
    nearbyVehicles?: WebNearbyVehiclePayload[];
    pollingIntervalMs?: number;
  };
}

// ------------------------------------------------------------------------------
// TRIP CANCEL MUTATION
// ------------------------------------------------------------------------------
export interface TripCancelVariables {
  current: boolean;
  uuid?: string;
}

export interface TripCancelResponseData {
  tripCancel?: boolean;
}

// ------------------------------------------------------------------------------
// PUDO LOCATION SEARCH & PLACE DETAILS
// ------------------------------------------------------------------------------
export interface PudoLocationSearchInput {
  latitude: number;
  longitude: number;
  query: string;
  type?: 'PICKUP' | 'DROPOFF';
}

export interface PudoLocationItem {
  id: string;
  provider: string;
  title?: string;
  addressLine1: string;
  addressLine2?: string;
  fullAddress?: string;
  latitude?: number;
  longitude?: number;
  source?: string;
  type?: string;
}

export interface PudoLocationSearchResponse {
  status?: string;
  data?: PudoLocationItem[] | { locations?: PudoLocationItem[] };
}

export interface PlaceDetailsInput {
  id: string;
  locale?: string;
  provider?: string;
  type?: string;
}

export interface PlaceDetailsData {
  id: string;
  title: string;
  addressLine1: string;
  addressLine2?: string;
  fullAddress?: string;
  lat: number;
  long: number;
  provider: string;
  type?: string;
  addressComponents?: Record<string, string>;
}

export interface PlaceDetailsResponse {
  status: string;
  data?: PlaceDetailsData;
}

// ------------------------------------------------------------------------------
// PRE-CHECKOUT & PAYMENTS (payments.uber.com)
// ------------------------------------------------------------------------------
export interface PreCheckoutEstimatedPaymentPlan {
  defaultPaymentProfile: {
    currencyAmount: {
      amountE5: number;
      currencyCode: string;
    };
    paymentProfileUUID: string;
    priceStatus?: string;
  };
  useCredits?: boolean;
}

export interface PreCheckoutOrderContext {
  base: {
    businessLocation: {
      type: string;
      location: {
        regionID: number;
        countryISO2: string;
      };
    };
  };
}

export interface PreCheckoutActionsRequest {
  checkoutSessionUUID: string;
  useCaseKey: string;
  estimatedPaymentPlan: PreCheckoutEstimatedPaymentPlan;
  orderContext: PreCheckoutOrderContext;
  isFirstCheckout?: boolean;
}

export interface PreCheckoutActionsResponse {
  status?: string;
  actions?: unknown[];
  [key: string]: unknown;
}

export interface PostPaymentSelectorChangeRequest {
  selectedPaymentProfileUUID: string;
  useCaseKey: string;
}

export interface PostPaymentSelectorChangeResponse {
  status?: string;
  [key: string]: unknown;
}

// ------------------------------------------------------------------------------
// GET PRE PLUS ONES DATA QUERY
// ------------------------------------------------------------------------------
export interface GetPrePlusOnesVariables {
  pickup: InputCoordinate;
  pickupTime?: number;
  vvid: number;
  skipVenue: boolean;
}

export interface GetPrePlusOnesResponseData {
  venue?: {
    id?: string;
    name?: string;
    hasVenue?: boolean;
    welcomeTitle?: string;
    welcomeDescription?: string;
    zones?: Array<{
      name?: string;
      pickupLocations?: Array<{
        coordinate?: InputCoordinate;
        name?: string;
        subtitle?: string;
      }>;
    }>;
  };
  ftux?: {
    main?: {
      caption?: string;
      subTitle?: string;
      title?: string;
    };
  };
}

// ------------------------------------------------------------------------------
// CANCELLATION INFORMATION QUERY
// ------------------------------------------------------------------------------
export interface CancellationInformationVariables {
  tripUUID: string;
  reservationUUID?: string;
  pickup?: {
    coordinate?: InputCoordinate;
    addressLine1?: string;
    addressLine2?: string;
    id?: string;
    nickname?: string;
    provider?: string;
  };
}

export interface CancellationInformationResponseData {
  cancellationInformation?: {
    acceptButtonTitle?: string;
    cancelButtonTitle?: string;
    chargeFee?: boolean;
    messages?: string[];
    title?: string;
  };
}

// ------------------------------------------------------------------------------
// SHARE TRIP QUERY
// ------------------------------------------------------------------------------
export interface ShareTripVariables {
  tripUUID: string;
  type?: 'RIDER_SHARE' | string;
  senderUUID?: string;
}

export interface ShareTripResponseData {
  shareTrip?: {
    shareURL?: string;
    __typename?: string;
  };
}

// ------------------------------------------------------------------------------
// DRIVER CHAT / THREAD QUERIES & MUTATIONS
// ------------------------------------------------------------------------------
export interface GetThreadByTrackingInfoVariables {
  request: {
    threadType: 'REGULAR_TRIP';
    trackingInfo: {
      tripUUID: string;
    };
  };
}

export interface GetThreadByTrackingInfoResponseData {
  getThreadByTrackingInfo?: {
    threadUUID?: string;
  };
}

export interface GetThreadVariables {
  request: {
    requester?: {
      participantMappedId?: string;
      participantServiceType?: string;
    };
    threadUUID: string;
  };
}

export interface ThreadMessageContentData {
  type?: string;
  text?: string;
  json?: string;
  custom?: { contentJson?: string };
  location?: { latitude: number; longitude: number };
  precannedContent?: { text: string; translated?: string; precannedKey?: string };
  textWithPrecannedSuggestions?: { encodedText?: string; precannedKeys?: string[] };
}

export interface ThreadMessageParticipantId {
  participantMappedId?: string;
  participantServiceType?: string;
  participantAppVariant?: string;
  participantUUID?: string;
}

export interface ThreadMessageSender {
  locale?: string;
  participantId?: ThreadMessageParticipantId;
  participantMeta?: string;
}

export interface ThreadMessage {
  messageUUID?: string;
  meta?: string;
  timestamp?: number;
  content?: {
    contentType?: string;
    contentData?: ThreadMessageContentData;
  };
  sender?: ThreadMessageSender;
  // Compatibilidade com payload anterior
  senderParticipantId?: ThreadMessageParticipantId;
  messageCapabilities?: {
    messageVisibility?: string;
  };
}

export interface GetThreadResponseData {
  getThread?: {
    threadType?: string;
    participantWithTurn?: {
      participantMappedId?: string;
      participantUUID?: string;
    };
    participants?: Array<{
      locale?: string;
      participantId?: ThreadMessageParticipantId;
      participantMeta?: string;
      uiConfiguration?: string;
    }>;
    messages?: ThreadMessage[];
  };
}

export interface SendTextMessageVariables {
  request: {
    threadUUID: string;
    throwOnFailure?: boolean;
    message: {
      content: {
        contentType: 'TEXT' | string;
        contentData: {
          text: string; // Base64 encoded UTF-8 string
        };
      };
      sender: {
        participantId: {
          participantMappedId: string;
          participantServiceType: 'UBER_RIDER_APP' | string;
        };
      };
    };
  };
}

export interface SendTextMessageResponseData {
  sendTextMessage?: {
    __typename?: string;
    message?: {
      isStopEnabled?: boolean;
      __typename?: string;
    };
  };
}

export interface UpdateMessageStatusVariables {
  request: {
    messageUUID: string;
    messageStatus: 'DELIVERED' | 'READ' | string;
    threadUUID: string;
    participantId: {
      participantMappedId: string;
      participantServiceType: 'UBER_RIDER_APP' | string;
    };
  };
}

export interface UpdateMessageStatusResponseData {
  updateMessageStatus?: {
    __typename?: string;
  };
}

/**
 * Representação normalizada e amigável da mensagem para frontend / API interna
 */
export interface NormalizedChatMessage {
  id: string;
  text: string;
  timestamp: number;
  isRider: boolean;
  senderName?: string;
  status?: 'SENT' | 'DELIVERED' | 'READ';
}

// ------------------------------------------------------------------------------
// CREATE & GET CONTACTS (BOUNCE GUEST)
// ------------------------------------------------------------------------------
export interface InputCreateBounceGuest {
  firstName: string;
  lastName: string;
  phoneNumber: string;
}

export interface CreateContactVariables {
  input: InputCreateBounceGuest;
}

export interface UberBounceGuestItem {
  id: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  __typename?: string;
}

export interface CreateContactResponseData {
  createContact: UberBounceGuestItem;
}

export interface GetContactsVariables {
  cityId?: number;
}

export interface GetContactsResponseData {
  contacts: UberBounceGuestItem[];
}



