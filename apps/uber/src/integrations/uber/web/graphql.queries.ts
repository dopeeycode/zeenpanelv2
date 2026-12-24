// ==============================================================================
// UBER WEB GRAPHQL QUERIES & MUTATIONS (m.uber.com/go/graphql)
// Source: Captured from authentic browser sessions (llms-txt-uber-riders.txt)
// ==============================================================================

/**
 * Consulta de produtos e cotação em tempo real (Upfront Fare).
 * Retorna lista de veículos disponíveis (Moto, UberX, Comfort), valores e identificadores de tarifação.
 */
/**
 * Consulta de produtos e cotação em tempo real (Upfront Fare).
 * Retorna lista de veículos disponíveis (Moto, UberX, Comfort), valores e identificadores de tarifação.
 * Extraído da sessão oficial de produção capturada em new-llm-txt-corrida.txt.
 */
export const PRODUCTS_QUERY = `
query Products($boostedVehicleId: String, $capacity: Int, $destinations: [InputCoordinate!]!, $hcvContext: InputRVWebCommonHCVContext, $includeRecommended: Boolean = false, $isHcv: Boolean, $isRiderCurrentUser: Boolean, $payment: InputPayment, $paymentProfileUUID: String, $pickup: InputCoordinate!, $pickupFormattedTime: String, $profileType: String, $profileUUID: String, $returnByFormattedTime: String, $stuntID: String, $targetProductType: EnumRVWebCommonTargetProductType) {
  products(
    boostedVehicleId: $boostedVehicleId
    capacity: $capacity
    destinations: $destinations
    hcvContext: $hcvContext
    includeRecommended: $includeRecommended
    isHcv: $isHcv
    isRiderCurrentUser: $isRiderCurrentUser
    payment: $payment
    paymentProfileUUID: $paymentProfileUUID
    pickup: $pickup
    pickupFormattedTime: $pickupFormattedTime
    profileType: $profileType
    profileUUID: $profileUUID
    returnByFormattedTime: $returnByFormattedTime
    stuntID: $stuntID
    targetProductType: $targetProductType
  ) {
    ...ProductsFragment
    __typename
  }
}

fragment ProductsFragment on RVWebCommonProductsResponse {
  defaultVVID
  hourlyTiersWithMinimumFare {
    ...HourlyTierFragment
    __typename
  }
  intercity {
    ...IntercityFragment
    __typename
  }
  links {
    iFrame
    text
    url
    __typename
  }
  productsUnavailableMessage
  tiers {
    ...TierFragment
    __typename
  }
  __typename
}

fragment BadgesFragment on RVWebCommonProductBadge {
  backgroundColor
  color
  contentColor
  icon
  inactiveBackgroundColor
  inactiveContentColor
  text
  __typename
}

fragment HourlyTierFragment on RVWebCommonHourlyTier {
  description
  distance
  fare
  fareAmountE5
  farePerHour
  minutes
  packageVariantUUID
  preAdjustmentValue
  __typename
}

fragment IntercityFragment on RVWebCommonIntercityInfo {
  oneWayIntercityConfig(destinations: $destinations, pickup: $pickup) {
    ...IntercityConfigFragment
    __typename
  }
  roundTripIntercityConfig(destinations: $destinations, pickup: $pickup) {
    ...IntercityConfigFragment
    __typename
  }
  __typename
}

fragment IntercityConfigFragment on RVWebCommonIntercityConfig {
  description
  onDemandAllowed
  reservePickup {
    ...IntercityTimePickerFragment
    __typename
  }
  returnBy {
    ...IntercityTimePickerFragment
    __typename
  }
  __typename
}

fragment IntercityTimePickerFragment on RVWebCommonIntercityTimePicker {
  bookingRange {
    maximum
    minimum
    __typename
  }
  header {
    subTitle
    title
    __typename
  }
  __typename
}

fragment TierFragment on RVWebCommonProductTier {
  products {
    ...ProductFragment
    __typename
  }
  title
  __typename
}

fragment ProductFragment on RVWebCommonProduct {
  badges {
    ...BadgesFragment
    __typename
  }
  cityID
  currencyCode
  description
  detailedDescription
  discountPrimary
  displayName
  estimatedTripTime
  etaInMin
  etaMax
  etaStringShort
  fares {
    capacity
    discountPrimary
    fare
    fareAmountE5
    hasPromo
    hasRidePass
    meta
    preAdjustmentValue
    suggestedUpfrontTipAmounts {
      amount {
        amountE5
        currencyCode
        __typename
      }
      displayString
      __typename
    }
    __typename
  }
  hasPromo
  hasRidePass
  hasBenefitsOnFare
  iconType
  id
  is3p
  isAvailable
  parentProductUuid
  preAdjustmentValue
  productClassificationTypeName
  productImageUrl
  productUuid
  rankedPricingExplainerText
  reserveEnabled
  vehicleViewUuid
  __typename
}
`.trim();

/**
 * Mutation de solicitação e despacho de corrida na Uber (Chamar Corrida).
 * Transmite as coordenadas de embarque/desembarque, veículo escolhido, perfil de pagamento e tarifação.
 * Extraído da sessão oficial de produção capturada em new-llm-txt-corrida.txt.
 */
export const TRIP_REQUEST_MUTATION = `
mutation TripRequest($attribution: InputAttribution, $capacity: Int, $delegateID: String, $destinations: [InputLocation!]!, $flightID: String, $guest: InputRVWebCommonBounceGuest, $itemDelivery: InputItemDelivery, $tapToRideMeta: InputTapToRideMeta, $tippingSpec: InputTippingSpec, $locationSource: EnumLocationSource, $meta: String!, $origin: InputOrigin!, $payment: InputTripPayment!, $pickupTimeMsec: Float, $type: EnumTripRequestType!, $hcvInfo: InputHCVInfo, $hourlyInfo: InputHourlyInfo, $vehicleView: InputVehicleView!, $waypointSpecs: [InputWaypointSpec!], $weChatTmsID: String, $riderPreferences: InputTripRequestRiderPreferences, $reservationJobPreferences: InputReservationJobPreferences) {
  tripRequest(
    attribution: $attribution
    capacity: $capacity
    delegateID: $delegateID
    destinations: $destinations
    flightID: $flightID
    guest: $guest
    hcvInfo: $hcvInfo
    hourlyInfo: $hourlyInfo
    itemDelivery: $itemDelivery
    tapToRideMeta: $tapToRideMeta
    tippingSpec: $tippingSpec
    locationSource: $locationSource
    meta: $meta
    origin: $origin
    payment: $payment
    pickupTimeMsec: $pickupTimeMsec
    riderPreferences: $riderPreferences
    reservationJobPreferences: $reservationJobPreferences
    type: $type
    vehicleView: $vehicleView
    waypointSpecs: $waypointSpecs
    weChatTmsID: $weChatTmsID
  ) {
    ...TripRequestFragment
    __typename
  }
}

fragment TripRequestFragment on RVWebCommonTripRequest {
  errorCode
  errorKey
  plusOne {
    ...PlusOneFragment
    __typename
  }
  riderHasCompletedTrips
  uuid
  checkoutActionParameters
  __typename
}

fragment PlusOneFragment on RVWebCommonPlusOne {
  buttonPrimary {
    buttonkey
    text
    __typename
  }
  buttonSecondary {
    buttonkey
    text
    __typename
  }
  meta
  subtitle
  title
  type
  __typename
}
`.trim();

/**
 * Consulta de refinamento de ponto de embarque/desembarque (PudoLocationRefinement).
 */
export const PUDO_LOCATION_REFINEMENT_QUERY = `
query PudoLocationRefinement($pickup: InputRVWebCommonCoordinate!, $pickupTime: Float, $vvid: Int!, $id: String, $provider: String, $source: EnumRVWebCommonLocationSource) {
  pudoLocationRefinement(
    pickup: $pickup
    pickupTime: $pickupTime
    vvid: $vvid
    id: $id
    provider: $provider
    source: $source
  ) {
    anchor {
      ...PudoFragment
      locationRefinementMeta {
        instructions
        segment
        __typename
      }
      timezone
      __typename
    }
    containingZonePolygonPoints {
      latitude
      longitude
      __typename
    }
    locations {
      ...RefinedLocationFragment
      __typename
    }
    mode
    __typename
  }
}

fragment PudoFragment on RVWebCommonPudoLocation {
  coordinate {
    latitude
    longitude
    __typename
  }
  coordinateRefined {
    pickup {
      latitude
      longitude
      __typename
    }
    dropoff {
      latitude
      longitude
      __typename
    }
    __typename
  }
  ...PudoFragmentBase
  __typename
}

fragment PudoFragmentBase on RVWebCommonPudoLocation {
  addressLine1
  addressLine2
  categories
  confidence
  id
  source
  provider
  tag
  type
  __typename
}

fragment RefinedLocationFragment on RVWebCommonRefinedLocation {
  accessPoints {
    ...AccessPointFragment
    __typename
  }
  coordinate {
    latitude
    longitude
    __typename
  }
  id
  name
  polygonPoints {
    latitude
    longitude
    __typename
  }
  __typename
}

fragment AccessPointFragment on RVWebCommonAccessPoint {
  coordinate {
    latitude
    longitude
    __typename
  }
  instructions
  name
  provider
  segment
  shouldGeneratePickupDispatchPin
  subtitle
  uuid
  __typename
`.trim();

/**
 * Consulta de status de viagem e rastreamento em tempo real (GetStatus).
 * Retorna motorista, veículo, placa, localização GPS, etapa da corrida, tempo estimado,
 * polylines da rota em tempo real, PIN de confirmação e veículos próximos.
 * Fonte: Captura direta de m.uber.com/go/graphql (linhas 4895-4920 de llms-txt-uber-riders.txt)
 */
export const GET_STATUS_QUERY = `
query GetStatus($latitude: Float!, $longitude: Float!, $share: InputShare, $targetProductType: EnumRVWebCommonTargetProductType) {
  status(
    latitude: $latitude
    longitude: $longitude
    share: $share
    targetProductType: $targetProductType
  ) {
    ...StatusFragment
    __typename
  }
}

fragment StatusFragment on RVWebCommonStatus {
  city {
    countryIso2
    currencyCode
    id
    name
    timezone
    __typename
  }
  clientStatus
  coordinate {
    latitude
    longitude
    __typename
  }
  lastRequest {
    jobUUID
    message
    note
    type
    __typename
  }
  nearbyVehicles {
    ...NearbyVehicleFragment
    __typename
  }
  pollingIntervalMs
  productsUnavailableMessage
  trip {
    ...TripFragment
    __typename
  }
  trips {
    ...TripFragment
    __typename
  }
  __typename
}

fragment NearbyVehicleFragment on RVWebCommonVehicle {
  bearing
  coordinate {
    latitude
    longitude
    __typename
  }
  etaInMin
  etaStringShort
  id
  mapImageUrl
  __typename
}

fragment TripFragment on RVWebCommonTrip {
  accessibleWaypointNumber
  banner {
    bannerType
    subtitle
    title
    __typename
  }
  canEditPickup
  cancelable
  capacity
  chat {
    participantServiceType
    threadUUID
    __typename
  }
  clientUUID
  clientStatus
  conciergeGuest {
    firstName
    operatorUUID
    sourceType
    uuid
    __typename
  }
  driver {
    name
    pictureUrl
    rating
    status
    uuid
    voice
    regulatoryLicenseDisplayString
    __typename
  }
  eta
  etaStringShort
  etaToDestination
  fareString
  features {
    enableAcceleratedSignup
    enableCancellation
    enableCurrentLocation
    enableDestinationChange
    enableDriverCall
    enableDriverChat
    enableDriverRecording
    enableMapUserLocation
    enablePrivacyNotice
    enableSafetyFeatures
    enableShare
  }
  fixedMarkers {
    coordinate {
      latitude
      longitude
      __typename
    }
    iconImage {
      heightPx
      url
      widthPx
      __typename
    }
    mapImage {
      heightPx
      url
      widthPx
      __typename
    }
    subtitle
    title
    __typename
  }
  isConnect
  isHCV
  isHourly
  isPocketDispatch
  isPendingPaymentConfirmation
  isRAPU
  isSharedRide
  paymentProfileUUID
  pinVerification {
    pin
    type
    __typename
  }
  polylines {
    id
    polyline
    provider
    __typename
  }
  productImageUrl
  renderRankingInformation
  shareToken
  statusMessage {
    detailMode
    subtitle
    title
    __typename
  }
  useCredits
  uuid
  vehicle {
    bearing
    colorTranslatedName
    coordinate {
      latitude
      longitude
      __typename
    }
    description
    etaStringShort
    id
    licensePlate
    make
    mapImageUrl
    model
    __typename
  }
  waypoints {
    coordinate {
      latitude
      longitude
      __typename
    }
    displayMarker
    etaInSeconds
    id
    nickname
    provider
    subtitle
    title
    type
    __typename
  }
  __typename
}
`.trim();

/**
 * Mutation de cancelamento de viagem (TripCancel).
 */
export const TRIP_CANCEL_MUTATION = `
mutation TripCancel($current: Boolean!, $uuid: String) {
  tripCancel(current: $current, uuid: $uuid)
}
`.trim();

/**
 * Consulta de dados pré-viagem (GetPrePlusOnesData).
 * Executada antes do checkout para validar disponibilidade de locais de embarque e boas-vindas.
 * Extraído de passo-passo-chamando-corrida.txt.
 */
export const GET_PRE_PLUS_ONES_DATA_QUERY = `
query GetPrePlusOnesData($pickup: InputCoordinate!, $pickupTime: Float, $vvid: Int!, $skipVenue: Boolean!) {
  venue(pickup: $pickup, pickupTime: $pickupTime, vvid: $vvid) @skip(if: $skipVenue) {
    ...VenueFragment
    __typename
  }
  ftux(pickup: $pickup, vvid: $vvid) {
    ...FtuxFragment
    __typename
  }
}

fragment VenueFragment on RVWebCommonVenue {
  id
  name
  hasVenue
  welcomeTitle
  welcomeDescription
  zones {
    ...ZoneFragment
    __typename
  }
  __typename
}

fragment ZoneFragment on RVWebCommonVenueZone {
  name
  pickupLocations {
    ...PickupLocationFragment
    __typename
  }
  __typename
}

fragment PickupLocationFragment on RVWebCommonVenuePickupLocation {
  coordinate {
    latitude
    longitude
    __typename
  }
  name
  subtitle
  __typename
}

fragment FtuxFragment on RVWebCommonFirstTimeUX {
  main {
    ...FtuxMainFragment
    __typename
  }
  image {
    ...FtuxImageFragment
    __typename
  }
  rows {
    ...FtuxRowFragment
    __typename
  }
  __typename
}

fragment FtuxRowFragment on RVWebCommonUIMessage {
  icon
  title
  __typename
}

fragment FtuxMainFragment on RVWebCommonUIMessage {
  caption
  subTitle
  title
  __typename
}

fragment FtuxImageFragment on RVWebCommonColorModeImage {
  dark
  light
  __typename
}
`.trim();

/**
 * Consulta de informações e custos de cancelamento (CancellationInformation).
 * Consulta se haverá taxa de cancelamento e mensagem informativa.
 * Extraído de passo-passo-chamando-corrida.txt.
 */
export const CANCELLATION_INFORMATION_QUERY = `
query CancellationInformation($tripUUID: String!, $reservationUUID: String!, $pickup: InputLocation) {
  cancellationInformation(
    tripUUID: $tripUUID
    reservationUUID: $reservationUUID
    pickup: $pickup
  ) {
    ...CancellationInformationFragment
    __typename
  }
}

fragment CancellationInformationFragment on RVWebCommonCancellationInfo {
  acceptButtonTitle
  cancelButtonTitle
  chargeFee
  messages
  title
  __typename
}
`.trim();

/**
 * Consulta para resgatar threadUUID de mensagens com o motorista pela viagem ativa.
 * Extraído de passo-passo-chamando-corrida.txt.
 */
export const GET_THREAD_BY_TRACKING_INFO_QUERY = `
query getThreadByTrackingInfo($request: GetThreadByTrackingInfoRequest__Input!) {
  getThreadByTrackingInfo(request: $request) {
    threadUUID
    __typename
  }
}
`.trim();

/**
 * Consulta para geração da URL oficial assinada de compartilhamento em tempo real (ShareTrip).
 * Fonte: Captura autêntica de produção em link-corrida-e-chat-tempo-real.txt
 */
export const SHARE_TRIP_QUERY = `
query ShareTrip($tripUUID: String!, $type: EnumSafetyShareTripType, $senderUUID: String) {
  shareTrip(tripUUID: $tripUUID, type: $type, senderUUID: $senderUUID) {
    shareURL
    __typename
  }
}
`.trim();

/**
 * Envio de mensagem de texto em tempo real para o motorista parceiro (sendTextMessage).
 * Mensagem de texto enviada em Base64 UTF-8 no campo message.content.contentData.text.
 * Fonte: Captura autêntica de produção em link-corrida-e-chat-tempo-real.txt
 */
export const SEND_TEXT_MESSAGE_MUTATION = `
mutation sendTextMessage($request: SendTextMessageRequest!) {
  sendTextMessage(request: $request) {
    __typename
    message {
      isStopEnabled
      __typename
    }
  }
}
`.trim();

/**
 * Confirmação de recebimento/leitura de mensagens no chat do motorista (updateMessageStatus).
 * Fonte: Captura autêntica de produção em link-corrida-e-chat-tempo-real.txt
 */
export const UPDATE_MESSAGE_STATUS_MUTATION = `
mutation updateMessageStatus($request: UpdateMessageStatusRequest!) {
  updateMessageStatus(request: $request) {
    __typename
  }
}
`.trim();

/**
 * Leitura de mensagens e configuração do chat em tempo real com o motorista parceiro (getThread).
 * Fonte: Captura autêntica de produção em link-corrida-e-chat-tempo-real.txt
 */
export const GET_THREAD_QUERY = `
query getThread($request: GetThreadRequest!) {
  getThread(request: $request) {
    threadType
    participantWithTurn {
      participantMappedId
      participantUUID
      __typename
    }
    participants {
      locale
      participantId {
        participantMappedId
        participantServiceType
        participantAppVariant
        participantUUID
        __typename
      }
      participantMeta
      uiConfiguration
      __typename
    }
    messages {
      messageUUID
      meta
      timestamp
      content {
        contentType
        contentData {
          __typename
          ... on TextType {
            type
            text
            __typename
          }
          ... on ContentJSON {
            type
            json
            __typename
          }
          ... on CustomData {
            type
            custom {
              contentJson
              __typename
            }
            __typename
          }
          ... on LocationData {
            type
            location {
              latitude
              longitude
              __typename
            }
            __typename
          }
          ... on PrecannedContent {
            type
            precannedContent {
              text
              translated
              precannedKey
              __typename
            }
            __typename
          }
          ... on TextWithPrecannedSuggestions {
            type
            textWithPrecannedSuggestions {
              encodedText
              precannedKeys
              __typename
            }
            __typename
          }
        }
        __typename
      }
      sender {
        locale
        participantId {
          participantMappedId
          participantServiceType
          participantAppVariant
          participantUUID
          __typename
        }
        participantMeta
        __typename
      }
      messageCapabilities {
        messageVisibility
        __typename
      }
      __typename
    }
    turnContext {
      isStopEnabled
      __typename
    }
    chatHeader {
      title {
        ...SwitchboardRichTextFields
        __typename
      }
      subtitle {
        subtitle {
          ...SwitchboardRichTextFields
          __typename
        }
        __typename
      }
      __typename
    }
    chatComposer {
      enabled
      visibility
      __typename
    }
    __typename
  }
}

fragment SwitchboardRichTextLeaf on SwitchboardRichTextElement {
  __typename
  ... on SwitchboardRichTextElementText {
    text {
      text {
        text
        __typename
      }
      __typename
    }
    __typename
  }
  ... on SwitchboardRichTextElementLink {
    url
    text {
      text {
        text
        __typename
      }
      __typename
    }
    __typename
  }
  ... on SwitchboardRichTextElementVector {
    data
    __typename
  }
}

fragment SwitchboardRichTextFields on SwitchboardRichText {
  accessibilityText
  richTextElements {
    ...SwitchboardRichTextLeaf
    ... on SwitchboardRichTextElementIndented {
      richTextElements {
        ...SwitchboardRichTextLeaf
        __typename
      }
      __typename
    }
    __typename
  }
  __typename
}
`.trim();

/**
 * Criação de contato de passageiro (Bounce Guest) diretamente na Uber.
 * Capturado da sessão de produção em curl-uber-adicionando-contato-mais-cotacao.txt
 */
export const CREATE_CONTACT_MUTATION = `
mutation CreateContact($input: InputRVWebCommonCreateBounceGuest!) {
  createContact(input: $input) {
    id
    firstName
    lastName
    phoneNumber
    __typename
  }
}
`.trim();

/**
 * Consulta de contatos/passageiros salvos na conta Uber.
 * Capturado da sessão de produção em curl-uber-adicionando-contato-mais-cotacao.txt
 */
export const GET_CONTACTS_QUERY = `
query GetContacts($cityId: Int) {
  contacts(cityId: $cityId) {
    ...ContactFragment
    __typename
  }
}

fragment ContactFragment on RVWebCommonBounceGuest {
  id
  firstName
  lastName
  phoneNumber
  __typename
}
`.trim();



