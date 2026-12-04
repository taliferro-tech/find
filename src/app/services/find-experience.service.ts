import { Injectable } from '@angular/core';
import { HttpClient, HttpEvent, HttpEventType, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { catchError, map, mergeMap } from 'rxjs/operators';
import { environment } from '../../environments/environment';

export type FindQueryType = 'entity' | 'question' | 'person' | 'weather' | 'conversion' | 'instant' | 'local' | 'movie' | 'sports' | 'news';
export type FindSourceType = 'official' | 'publisher' | 'government' | 'academic' | 'medical' | 'encyclopedia';
export type FindFeedbackRating = 'excellent' | 'good' | 'fair' | 'poor';

export interface FindFeedbackPayload {
  rating: FindFeedbackRating;
  comment?: string | null;
  query?: string | null;
  queryType?: string | null;
}

export interface FindBusinessHoursPeriod {
  open: string;
  close: string;
}

export interface FindBusinessHoursDay {
  day: string;
  periods: FindBusinessHoursPeriod[];
  isClosed?: boolean;
  isTwentyFourHours?: boolean;
}

export interface FindBusinessHours {
  timezone?: string;
  isOpenNow?: boolean;
  statusText?: string;
  days: FindBusinessHoursDay[];
  holidayNotes?: string[];
  sourceUrl?: string;
}

export interface FindAnswerReference {
  title: string;
  url: string;
  displayUrl: string;
  sourceType: FindSourceType;
}

export interface FindAnswerBlock {
  text: string;
  imageUrl?: string;
  references: FindAnswerReference[];
}

export interface FindRankedResult {
  rank: number;
  title: string;
  summary: string;
  answer?: string;
  // Client-only: the /find/summarize text for the top card. Shown in its own
  // box under the result, never in place of the result's own text.
  aiSummary?: string;
  url: string;
  displayUrl: string;
  imageUrl: string;
  sourceType: FindSourceType;
  confidence: number;
  pills: string[];
  isFirstParty?: boolean;
  /** A shop in our Store guides, in a nearby list; findQuery opens its store page. */
  isGuideShop?: boolean;
  findQuery?: string;
  entityId?: string;
  entityName?: string;
  logoUrl?: string;
  // A place from a "near me" list: its Google place id and what kind of
  // place it is, so a restaurant opens its full page (photos, dishes, reviews).
  placeId?: string;
  entityType?: 'restaurant' | 'store' | 'service';
  hours?: FindBusinessHours;
  address?: string;
  phone?: string;
  // Every verified location of a business that has more than one.
  locations?: FindBusinessLocation[];
  // "Why this result": short reasons the page doesn't already show.
  reasons?: string[];
  // Set on News/Sports headlines served from the hourly RSS snapshot.
  rssSource?: string;
  publishedAt?: string;
}

/** An exact answer Find works out itself: date math, tips, percentages, sunrise/sunset. */
export interface FindInstantAnswer {
  kind: 'date' | 'tip' | 'percent' | 'sun';
  label: string;
  value: string;
  title: string;
  detail?: string;
}

/** A watched result ("Watch a find"); see findWatch.service.js in the backend. */
export interface FindWatch {
  id: string;
  query: string;
  url: string;
  title: string;
  kind: 'price' | 'hours' | 'topic' | 'page' | 'game';
  createdAt: number;
  expiresAt: number;
  expired: boolean;
  lastCheckedAt: number | null;
  lastChange: { at: number; summary: string } | null;
  /** Changed since this device last opened its Watching list. */
  changed: boolean;
  current: string;
  /** A game watch: which game and which alerts. */
  game?: FindGameWatch;
}

export interface FindGameWatch { league: FindSportsLeague; eventId: string; alerts: FindGameAlerts }
export interface FindGameAlerts { start: boolean; scores: boolean; final: boolean }

/** A follow-up question about one result (POST /find/followup). */
export interface FindFollowupResponse {
  success: boolean;
  /** "search": the question wanted something else; run searchQuery instead. */
  mode: 'answer' | 'search';
  answered: boolean;
  answer: string;
  sources: Array<{ title: string; url: string; displayUrl: string }>;
  searchQuery: string;
}

export interface FindBusinessLocation {
  name: string;
  address: string;
  phone?: string;
  mapsUrl?: string;
  distance?: string;
  /** The location's own (public) position, for working out distance on the device. */
  latitude?: number | null;
  longitude?: number | null;
}

export interface FindWeatherResult {
  location: string;
  latitude?: number;
  longitude?: number;
  postalCode?: string;
  timezone?: string;
  tempF: number;
  feelsLikeF: number;
  condition: string;
  description: string;
  iconUrl: string;
  humidity: number;
  windMph: number;
  highF?: number;
  lowF?: number;
  updatedAt?: string;
  forecast?: FindWeatherForecastDay[];
}

export interface FindWeatherForecastDay {
  date: string;
  label: string;
  condition: string;
  description?: string;
  iconUrl?: string;
  highF?: number;
  lowF?: number;
}

export type FindConversionCategory = 'currency' | 'temperature' | 'distance' | 'weight' | 'length' | 'volume' | 'speed' | 'area' | 'data';

export interface FindConversionResult {
  category: FindConversionCategory;
  inputAmount: number;
  inputUnit: string;
  inputUnitLabel?: string;
  outputAmount: number;
  outputUnit: string;
  outputUnitLabel?: string;
  rate?: number;
  /** Every supported currency against inputUnit (backend conversions only). */
  rates?: Record<string, number>;
  /** Every unit in the category, with its factor to the category's base unit (backend unit conversions). */
  unitOptions?: Array<{ value: string; label: string; factor?: number }>;
  rateUpdatedAt?: string;
  source?: string;
}

export interface FindMovieRatings {
  title: string;
  year: string;
  rated?: string | null;
  runtime?: string | null;
  genre?: string | null;
  director?: string | null;
  actors?: string | null;
  plot?: string | null;
  posterUrl?: string | null;
  imdbRating?: string | null;
  imdbVotes?: string | null;
  imdbId?: string | null;
  metascore?: string | null;
  rottenTomatoesScore?: string | null;
}

// Single-item results (docs/design_handoff_find_single_results): a query that
// clearly names one thing gets one rich card: an NFL, NBA, MLB or college
// team, a store, a restaurant, a local service, a 16Ahead Store shop, or
// (round 5) a country, US state, city, movie, TV show, artist, album or song,
// or a word to define ("define serendipity").
export type FindEntityType = 'game' | 'howto' | 'word' | 'sports' | 'store' | 'restaurant' | 'service' | 'shop' | 'country' | 'state' | 'city' | 'movie' | 'tv' | 'artist' | 'album' | 'song' | 'company' | 'product' | 'corporation' | 'item' | 'guide';
export type FindSportsLeague = 'nfl' | 'nba' | 'mlb' | 'college-football' | 'mens-college-basketball';

export interface FindEntity {
  type: FindEntityType;
  label: string;
  id: string;
  name: string;
  logoUrl: string | null;
  // Teams
  league?: FindSportsLeague;
  abbr?: string;
  shortName?: string;
  color?: string | null;
  links?: { espn: string; schedule: string; stats: string; tickets: string; site?: string; siteName?: string };
  // Businesses and 16Ahead Store shops
  website?: string;
  // 16Ahead Store shops: the shop's own colors
  tint?: string | null;
  tintFg?: string | null;
  tintDark?: string | null;
  tintFgDark?: string | null;
}

export type FindEntitySection = 'game' | 'photos' | 'reviews' | 'dishes' | 'retail' | 'products' | 'answer' | 'video' | 'word' | 'team' | 'games' | 'leaders' | 'news' | 'summary' | 'place' | 'details' | 'sale' | 'shop' | 'region' | 'local' | 'todo' | 'title' | 'facts' | 'show' | 'apple' | 'overview' | 'market' | 'videos' | 'guide';

/** Every card this app can draw; the backend sends nothing else (newer cards stay off older apps). */
export const FIND_CARD_TYPES: FindEntityType[] = [ 'game', 'howto', 'word', 'sports', 'store', 'restaurant', 'service', 'shop', 'country', 'state', 'city', 'movie', 'tv', 'artist', 'album', 'song', 'company', 'product', 'corporation', 'item', 'guide' ];

/** Guide card ("gifts seattle"): the guide itself, the same data as its page (backend findGuidePages guideData). */
export interface FindGuideShop { name: string; city: string; domain: string; url: string; imageUrl: string | null; summary: string }
export interface FindGuideSection {
  path: string;
  url: string;
  title: string;
  city: string;
  state: string;
  category: string;
  kind: 'shop' | 'place';
  emoji: string;
  colors: { background: string; ink: string; end: string };
  count: number;
  countLabel: string;
  intro: string;
  reviewed: string;
  addShopUrl: string | null;
  shops: FindGuideShop[];
}

/** Game page (design_handoff_find_game_restaurant_retail, part A): one game from ESPN. */
export type FindGameStatus = 'pre' | 'live' | 'final' | 'postponed';
export interface FindGameTeam { id: string; abbr: string; name: string; shortName: string; record: string; color: string | null; rank: number | null; standing: string }
export interface FindGameSection {
  id: string;
  league: FindSportsLeague;
  leagueName: string;
  round: string;
  status: FindGameStatus;
  statusDetail: string;
  start: string | null;
  tv: string;
  venue: { name: string; city: string };
  line: { spread: string; overUnder: string } | null;
  away: FindGameTeam;
  home: FindGameTeam;
  score: { away: string; home: string } | null;
  byPeriod: { word: string; count: number; away: ( string | null )[]; home: ( string | null )[] } | null;
  live: { period: number | null; clock: string; detail: string; possession: 'home' | 'away' | null; downDistance: string; outs: number | null } | null;
  plays: { teamAbbr: string; teamColor: string | null; title: string; detail: string; scoreAfter: string }[];
  leaders: { name: string; teamAbbr: string; pos: string; category: string; line: string }[];
  links: { gamecast: string; recap: string; boxscore: string; preview: string; tickets: string };
  series: { label: string; record: string; games: { id: string; number: number; date: string; status: 'pre' | 'live' | 'final'; result: string; current: boolean }[] } | null;
  past: { id: string; date: string; venue: string; result: string; recapUrl: string }[];
  updatedAt: string;
}

/** How-to answer (design_handoff_find_howto_video): the answer first, then one video. */
export interface FindHowToAnswer {
  title: string;
  category: 'recipe' | 'diy' | 'tech' | 'other';
  facts: { label: string; value: string }[];
  meta: string;
  summary: { text: string; sources: { name: string; url: string }[] };
  steps: { title: string; detail: string }[];
  ingredients?: string[];
  tools?: string[];
  moreUrl: string;
}

export interface FindHowToVideo {
  /** 'youtube', or '16ahead' for our own video (find.16ahead.com/videos), played here from mp4. */
  provider: 'youtube' | '16ahead';
  id: string;
  title: string;
  channel: string;
  views: number;
  durationSec: number;
  duration: string;
  thumbUrl: string;
  chapters: { title: string; sec: number }[];
  /** Our own videos only. */
  mp4?: string;
  captions?: string;
  pageUrl?: string;
  aspect?: string;
}

export interface FindHowToVideoSection {
  video: FindHowToVideo | null;
  /** The chapter (seconds) each step starts at, or null. */
  stepChapters: ( number | null )[];
  moreUrl: string;
  /** "More 16Ahead videos" when the video is ours. */
  moreLabel?: string;
}

/** A team's latest videos (design_handoff_find_team_videos), shown behind curtains in the team's colors. */
export interface FindTeamVideos {
  team: string;
  league: string;
  colors: { primary: string; accent: string };
  /** A restaurant's food reviews: its own heading, line and curtain colours. */
  heading?: string;
  blurb?: string;
  curtains?: { c1: string; c2: string; c3: string; gold: string };
  moreUrl: string;
  videos: { id: string; title: string; type: string | null; channel: string; publishedAt: string | null; durationSec: number; duration: string; embeddable: boolean }[];
}

/** A dictionary entry ("define <word>"), trimmed by the backend by fixed rules, never reworded. */
export interface FindWordSection {
  word: string;
  phonetic: string;
  audioUrl: string | null;
  meanings: Array<{
    partOfSpeech: string;
    definitions: Array<{ text: string; example: string }>;
    moreCount: number;
    synonyms: string[];
    antonyms: string[];
  }>;
  sourceUrl: string;
  sourceName: string;
  license: string;
  licenseUrl: string;
}

export interface FindStatTile { label: string; value: string; sub: string }
export interface FindEntityTag { text: string; tone: 'blue' | 'green' | 'cyan' | 'pink' | 'violet' | 'yellow' | 'plain' }
/** A list row the backend has already worded: name left, value right, optional sub-line. */
export interface FindListRow { name: string; value: string; sub: string; url?: string }
export interface FindKeyFact { value: string; label: string }

export interface FindSportsTeamSection {
  record: string;
  standing: string;
  division: { division: string; place: number; rows: Array<{ abbr: string; name: string; record: string; isTeam: boolean }> } | null;
  /** College teams: the conference and AP ranking tags. */
  tags?: FindEntityTag[];
  tiles: FindStatTile[];
  keyFacts: FindKeyFact[];
  imageUrl: string | null;
  imageAlt: string;
}

export interface FindGameSide { abbr: string; name: string; score: string | null; winner: boolean }

export interface FindSportsGame {
  id: string;
  date: string;
  state: 'pre' | 'in' | 'post';
  homeAway: 'vs' | 'at';
  opponent: string;
  opponentAbbr: string;
  home: FindGameSide;
  away: FindGameSide;
  result: 'W' | 'L' | 'T' | '';
  score: string;
  network: string;
  venue: string;
  recap?: string;
  line?: string;
}

export interface FindSportsLiveGame extends FindSportsGame {
  period: string;
  clock: string;
  detail: string;
  situation: string;
}

export interface FindSportsGamesSection {
  live: FindSportsLiveGame | null;
  last: FindSportsGame | null;
  next: FindSportsGame | null;
  recent: Array<{ opponent: string; homeAway: 'vs' | 'at'; result: string; score: string }>;
}

export interface FindLeaderRow { label: string; name: string; position: string; stat: string; detail: string }
export interface FindSportsLeadersSection { offense: FindLeaderRow[]; defense: FindLeaderRow[]; offenseTitle?: string; defenseTitle?: string }
export interface FindNewsArticle { headline: string; description: string; published: string | null; url: string; imageUrl: string | null }
export interface FindSportsNewsSection { articles: FindNewsArticle[] }
export interface FindEntitySummary { text: string; sources: string[]; kind?: 'preview' | 'summary' | 'recap' }

/** A clip on a card: an MP4 (with an optional light-theme version) or a YouTube link. */
export interface FindCardVideo { url: string; urlLight?: string; poster?: string; posterLight?: string; title: string; sub: string; duration: string }

// Our own company and products (design_handoff_find_taliferro_results 5a–5c).
// Everything on the card is our approved wording, in one "overview" section.
export interface FindProductRow { id: string; name: string; iconUrl: string; url: string }
export interface FindFirstPartyContact { kind: 'call' | 'email' | 'directions' | 'website'; label: string; value: string; url: string }
export interface FindNamedRow { name: string; value: string; sub?: string; url?: string; tone?: 'strong' | 'mixed' | 'weak' }
/** A product someone might buy ("dell xps 14"): a store's price, as its page last showed it. */
export interface FindStorePrice { store: string; name: string; price: string; url: string; lowest: boolean }
export interface FindFirstPartyOverview {
  context: string;
  tags: FindEntityTag[];
  meta: Array<{ value: string; strong?: boolean }>;
  videos: FindCardVideo[];
  panel: { kind: 'contact' | 'steps' | 'prices'; label: string; title?: string; text?: string; contacts?: FindFirstPartyContact[]; steps?: string[]; prices?: FindStorePrice[] };
  tiles: FindStatTile[];
  groups?: Array<{ name: string; products: FindProductRow[] }>;
  usedBy?: Array<FindProductRow & { text: string }>;
  founder?: { name: string; role: string; photoUrl: string; linkedin: string };
  /** Another company's products ("iPhone", "Mac") and leaders, as pills and rows. */
  chips?: { title: string; items: string[] } | null;
  /** Rows; a product's reviews carry the verdict (sub), a link and how good the score is (tone). */
  lists?: Array<{ title: string; rows: FindNamedRow[] }>;
  more?: Array<{ title: string; text?: string; rows?: Array<{ name: string; value: string; url?: string }> }>;
  faq?: Array<{ q: string; a: string }>;
  actions: Array<{ kind: string; label: string; shortLabel: string; url: string }>;
  footer: string;
}

// Another company ("apple", 5e) uses the same overview, filled from
// Wikidata and the SEC; its market data and videos come in their own
// sections because they're slower and can fail on their own.
export interface FindCompanyMarket {
  /** Market cap, or the share price when the share count isn't known. */
  tile: FindStatTile | null;
  /** The next earnings report, for the cyan panel. */
  next: { label: string; title: string; text: string; date: string } | null;
  sources: string[];
}
export interface FindCompanyVideos { videos: FindCardVideo[] }
/** Another company's news this week: the card's News button lists it in Find. */
export interface FindCompanyNewsArticle { headline: string; description: string; source: string; url: string; imageUrl: string | null; published: string | null }
export interface FindCompanyNews { articles: FindCompanyNewsArticle[] }

// Countries, US states and cities (round 5, types 7–9). Tiles and rows arrive
// already worded, so the card only lays them out.
export interface FindRegionSection {
  tags: FindEntityTag[];
  meta: Array<{ label: string; value: string }>;
  thumbUrl: string | null;
  imageUrl: string | null;
  imageAlt: string;
  tiles: FindStatTile[];
  lists: Array<{ title: string; rows: FindListRow[] }>;
  /** A country's currency against the dollar, for "Convert USD to …". */
  currency: { code: string; rate: number } | null;
  advisory: { level: number; text: string; url: string } | null;
  links: { wikipedia: string; website: string; map: string };
}

export interface FindRegionLocal {
  place: string;
  /** IANA zone; the card keeps the clock running itself. */
  timeZone: string;
  weather: { temperature: number; unit: 'F' | 'C'; condition: string; high: number | null; low: number | null } | null;
}

export interface FindRegionTodo { rows: FindListRow[] }

// Movies and TV shows (round 5, types 1–2): OMDb scores and facts (title),
// Wikidata money and cast roles (facts, movies), TVmaze episodes (show, TV).
export interface FindMediaScore { source: 'imdb' | 'rt' | 'mc'; label: string; value: string; scale: string }

export interface FindMediaTitleSection {
  posterUrl: string | null;
  tags: FindEntityTag[];
  meta: string[];
  scores: FindMediaScore[];
  scoresVia: string;
  plot: string;
  awards: string;
  tiles: FindStatTile[];
  /** Movies: theaters (about ten weeks after opening), coming, or released. */
  status?: 'theaters' | 'coming' | 'released';
  released?: string | null;
  cast?: FindListRow[];
  crew?: FindListRow[];
  links: { imdb: string; trailer: string; tickets?: string; watch?: string };
}

export interface FindMovieFactsSection {
  tiles: FindStatTile[];
  cast: FindListRow[] | null;
  composer: string;
  distributors: string[];
  links: { website: string; wikipedia: string };
}

// Artists, albums and songs (round 5, types 3–5): Wikidata facts, iTunes
// tracks and previews. No lyrics (they need a licence): a Genius link.
export interface FindMusicFactsSection {
  artist: string;
  album: string;
  released: string | null;
  imageUrl: string | null;
  tiles: FindStatTile[];
  credits: FindListRow[];
  members: FindListRow[];
  reviews: Array<{ source: string; score: string }>;
  // Taliferro Music's own artists: where the radio plays them, and their Bandcamp.
  links: { spotify: string; youtube: string; genius: string; website: string; wikipedia: string; radio?: string; bandcamp?: string };
  appleId?: string;
}

export interface FindMusicTrack { number: number | null; name: string; length: string; previewUrl: string | null; url: string; album?: string }

export interface FindMusicAppleSection {
  artworkUrl?: string | null;
  // Song
  track?: FindMusicTrack;
  album?: string;
  // Album
  tracks?: FindMusicTrack[];
  trackCount?: number;
  length?: string;
  copyright?: string;
  // Artist
  topSongs?: FindMusicTrack[];
  albums?: FindListRow[];
  albumCount?: number;
  latest?: { name: string; kind: string; released: string; artworkUrl: string | null; url: string } | null;
  links: { apple: string; appleAlbum?: string; appleArtist?: string };
}

export interface FindTvEpisode { code: string; name: string; airstamp: string | null; airdate: string; runtime: number | null }

export interface FindTvShowSection {
  status: string;
  statusTag: string;
  service: string;
  serviceUrl: string;
  next: FindTvEpisode | null;
  latest: FindTvEpisode | null;
  imageUrl: string | null;
  tiles: FindStatTile[];
  seasons: FindListRow[];
  cast: FindListRow[];
  episodes: FindListRow[];
  currentSeason: number | null;
  links: { guide: string };
}
export interface FindRegionNews { articles: Array<{ headline: string; source: string; published: string | null; url: string; imageUrl: string | null }> }

export interface FindPlaceLocation {
  name: string;
  address: string;
  shortAddress: string;
  city: string;
  phone: string;
  distanceMi: number | null;
  openNow: boolean | null;
  open24Hours: boolean;
  nextCloseTime: string | null;
  nextOpenTime: string | null;
  utcOffsetMinutes: number | null;
  mapsUrl: string;
  directionsUrl: string;
}

export interface FindPlaceSection {
  /** Null for an online-only shop from the Store guides (no Google Maps listing). */
  nearest: FindPlaceLocation | null;
  others: FindPlaceLocation[];
  /** False when the visitor's position wasn't available: "nearest" is Google's pick. */
  usedPosition: boolean;
  rating: { value: number; count: number } | null;
  priceLevel: string;
  category: string;
  website: string;
  hoursWeek: Array<{ day: string; hours: string }>;
  serves: string[];
  about: string;
  photoUrl: string | null;
  /** The richer restaurant and store pages (design_handoff_find_game_restaurant_retail). */
  photos?: FindPlacePhoto[];
  photoCount?: number;
  priceRange?: string;
  placeId?: string;
  /** An online-only guide shop: its name, "Los Angeles, CA", and online: true. */
  name?: string;
  city?: string;
  online?: boolean;
}

export interface FindPlacePhoto { url: string; author: string; authorUrl: string }
export interface FindPlacePhotos { photos: FindPlacePhoto[]; mapsUrl: string }

/** "What people say": Google's rating and reviews, grouped into themes by 16Ahead. */
export interface FindReviewsSection {
  rating: number | null;
  count: number;
  /** How many reviews the themes come from. */
  grouped: number;
  themes: { text: string; count: number; tone: 'green' | 'cyan' | 'pink' | 'yellow' | 'amber' }[];
  quotes: { text: string; stars: number | null; date: string | null; author: string }[];
  mapsUrl: string;
}

export interface FindDishesSection { dishes: { name: string; note: string; price: string }[]; menuUrl: string }

export interface FindRetailSection {
  knownFor: string;
  madeIn: string;
  prices: string;
  returns: string;
  shipsNationwide: boolean;
  fitNote: string;
  instagram: string;
  shop: { name: string; slug: string; url: string } | null;
  /** A shop in the Store guides that hasn't joined 16Ahead Store yet. */
  listing?: { wantUrl: string; claimUrl: string } | null;
}

export interface FindProductsSection {
  source: '16ahead' | 'website' | 'sale';
  title: string;
  total: number;
  seeAllUrl: string;
  products: { title: string; price: string; imageUrl: string | null; url: string; stock: string }[];
}

export interface FindAskResult {
  count: number;
  best: { title: string; price: string; imageUrl: string | null; url: string } | null;
  searchUrl: string;
  referral: { store: string; location: string; url: string; heading: string } | null;
}

export interface FindPlaceDetails {
  sales?: Array<{ title: string; discount: string; detail: string; endsAt: string }>;
  popular?: Array<{ name: string; description?: string; price: string }>;
  services?: Array<{ name: string; price: string; duration: string }>;
  menuUrl?: string;
}

/** A store's own sale pages: "Women's Shoes on Sale", $58–$63, was $69. */
export interface FindSaleSection {
  items: Array<{ title: string; url: string; imageUrl: string | null; price: string; was: string }>;
}

export interface FindShopProduct { id: string; title: string; price: string; imageUrl: string | null; url: string; watchUrl: string }

export interface FindShopSection {
  description: string;
  heroLine: string;
  category: string;
  location: string;
  features: string[];
  productCount: number;
  collections: Array<{ name: string; count: number }>;
  shipping: string[];
  freeShippingOver: string;
  returns: string;
  products: FindShopProduct[];
  url: string;
}

export interface FindSearchResponse {
  success: boolean;
  query: string;
  normalizedQuery: string;
  queryType: FindQueryType;
  /** The search is for something to buy (TODD Market's strip shows only then). */
  shoppingIntent?: boolean;
  /** A nearby shopping search's thing to buy ("dress shoes"), for the Store strip. */
  productQuery?: string;
  handoff?: {
    route: string;
    query: string;
  } | null;
  answer?: FindAnswerBlock | null;
  /** "See denturists near Vancouver, BC": a question that names a place and leads to hiring someone there. Tapping runs `query`. */
  localOffer?: { service: string; place: string; query: string } | null;
  weather?: FindWeatherResult | null;
  conversion?: FindConversionResult | null;
  instant?: FindInstantAnswer | null;
  movieRatings?: FindMovieRatings | null;
  results: FindRankedResult[];
  selectedIndex: number;
  // True when the results are News/Sports headlines from the RSS snapshot.
  rssBacked?: boolean;
  /** What this search earned (Find Score), when the backend recorded it. */
  score?: FindScoreAward;
  /** Daily Find: this search counted toward today's question. */
  daily?: { date: string; searches: number };
  timings?: {
    totalMs: number;
    planMs: number;
    enrichMs: number;
    summarizeMs: number;
    candidateCount: number;
    enrichedCount: number;
  };
}

// ── Find Score (the backend awards every point; see findScore.service.js) ──
export type FindScoreBadgeState = 'earned' | 'locked' | 'mystery';

export interface FindScoreBadge {
  id: string;
  group: 'searches' | 'streaks' | 'cards' | 'daily';
  title: string;
  copy: string;
  icon: string;
  hidden?: boolean;
  goal?: string;
  state?: FindScoreBadgeState;
  earnedAt?: number;
  /** Share of active Finders holding it (once enough people play). */
  rarity?: number;
  rare?: boolean;
}

export interface FindRank {
  name: string;
  min: number;
  level: number;
  next: { name: string; min: number; toGo: number } | null;
}

/** What one search, rating or card earned. */
export interface FindScoreAward {
  points: number;
  reasons: { reason: string; points: number }[];
  total: number;
  weekScore: number;
  rank: FindRank;
  rankUp: string | null;
  streak: number;
  usedFreeMiss?: boolean;
  newBadges: FindScoreBadge[];
}

export interface FindScoreProfile {
  nickname: string;
  hasNickname: boolean;
  publicCode: string;
  score: number;
  weekScore: number;
  weekKey?: string;
  rank: FindRank;
  streak: { count: number; best: number; lastDay: string };
  searchCount: number;
  imported: boolean;
  hasRecoveryCode: boolean;
  shareUrl: string;
  badges: FindScoreBadge[];
  /** "Top 10% this week" (1, 5, 10 or 25), once enough people play. */
  weekTop?: number | null;
}

/** A crew: a small private friends board (findCrews.service.js). */
export interface FindCrewMember {
  place: number;
  nickname: string;
  publicCode: string;
  you: boolean;
  weekScore: number;
  score: number;
  rank: string;
  streak: number;
  dailyToday: number | null;
}

export interface FindCrew {
  code: string;
  name: string;
  inviteUrl: string;
  isOwner: boolean;
  week: string;
  members: FindCrewMember[];
}

/** Today's Daily Find for this browser (findDaily.service.js). */
export interface FindDailyState {
  available: boolean;
  date: string;
  question?: string;
  status?: 'new' | 'playing' | 'answered';
  searches?: number;
  /** Only after the first search. */
  choices?: string[];
  result?: {
    choice: number;
    correct: boolean;
    answerIndex: number;
    points: number;
    beat: number | null;
    explanation: string;
    sourceUrl: string;
    sourceTitle: string;
    /** A link whose preview shows this result (find.16ahead.com/d/<date>/<code>). */
    shareUrl?: string;
  };
  /** What answering earned (Find Score), on the answer reply only. */
  score?: FindScoreAward;
}

/**
 * What a streamed search sends while it works (results first): the stage it's
 * on, the web search's cards before any page is checked, then the full response.
 */
export type FindSearchEvent =
  | { type: 'stage'; stage: 'planning' | 'checking'; pageCount?: number }
  | { type: 'results'; response: FindSearchResponse }
  | { type: 'final'; response: FindSearchResponse };

@Injectable( {
  providedIn: 'root'
} )
export class FindExperienceService {
  private readonly apiRoot = environment.backendURL;
  private readonly localApiRoot = this.buildLocalApiRoot();

  constructor ( private readonly http: HttpClient ) { }

  search ( payload: {
    query: string;
    context?: string | null;
    maxResults?: number;
    latitude?: number | null;
    longitude?: number | null;
    dailyDate?: string | null;
  } ): Observable<FindSearchResponse> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    const body = this.searchBody( payload );

    return this.postWithLocalFallback<FindSearchResponse>( '/find/search', body, { headers } )
      .pipe( map( response => this.applyLocalConversionFallback( response, body.query ) ) );
  }

  private searchBody ( payload: {
    query: string;
    context?: string | null;
    maxResults?: number;
    latitude?: number | null;
    longitude?: number | null;
    dailyDate?: string | null;
  } ) {
    const postalCode = this.extractPostalCode( payload?.query );
    const hasCoordinates = Number.isFinite( payload?.latitude ) && Number.isFinite( payload?.longitude );
    const body = {
      query: String( payload?.query || '' ).trim(),
      context: String( payload?.context || '' ).trim() || null,
      ...( postalCode ? { postalCode } : {} ),
      ...( hasCoordinates ? { latitude: payload!.latitude, longitude: payload!.longitude } : {} ),
      maxResults: Math.max( 1, Math.min( 16, Number( payload?.maxResults ) || 16 ) ),
      timeZone: this.userTimeZone(),
      // Answer types this app can show; the backend leaves them out for apps that can't.
      features: [ 'instant', 'units' ],
      // Find Score: the backend adds this browser's points for the search.
      deviceId: this.deviceId,
      // Daily Find: a search made while playing today's question.
      ...( payload?.dailyDate ? { dailyDate: payload.dailyDate } : {} )
    };
    return body;
  }

  /**
   * The same search, results first: emits the stage, the early cards and then
   * `final` (the same response `search` returns), and completes. A backend
   * or proxy that sends one plain JSON reply just produces `final`.
   */
  searchStream ( payload: Parameters<FindExperienceService['search']>[0] ): Observable<FindSearchEvent> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    const body = { ...this.searchBody( payload ), stream: true };
    let consumed = 0;
    const take = ( text: string, complete: boolean ): FindSearchEvent[] => {
      const end = complete ? text.length : text.lastIndexOf( '\n' ) + 1;
      if ( end <= consumed ) return [];
      const chunk = text.slice( consumed, end );
      consumed = end;
      return chunk.split( '\n' ).map( line => line.trim() ).filter( Boolean )
        .map( line => this.toSearchEvent( line, body.query ) )
        .filter( ( event ): event is FindSearchEvent => !!event );
    };
    return this.postEventsWithLocalFallback( '/find/search', body, headers ).pipe(
      mergeMap( ( event: HttpEvent<string> ) => {
        if ( event.type === HttpEventType.DownloadProgress ) return take( ( event as { partialText?: string } ).partialText || '', false );
        if ( event.type === HttpEventType.Response ) {
          const text = event.body || '';
          // A whole reply that arrived at once as one JSON document (not lines).
          if ( consumed === 0 && !text.trim().startsWith( '{"type"' ) ) {
            consumed = text.length;
            const single = this.toSearchEvent( text.replace( /\n/g, ' ' ), body.query );
            return single ? [ single ] : [];
          }
          return take( text, true );
        }
        return [];
      } ),
    );
  }

  private toSearchEvent ( line: string, query: string ): FindSearchEvent | null {
    let message: any;
    try {
      message = JSON.parse( line );
    } catch {
      return null;
    }
    if ( message?.type === 'stage' ) return { type: 'stage', stage: message.stage, pageCount: message.pageCount };
    if ( message?.type === 'results' ) {
      return { type: 'results', response: {
        success: true, query: message.query || query, normalizedQuery: message.query || query,
        queryType: message.queryType, shoppingIntent: message.shoppingIntent, productQuery: message.productQuery,
        results: Array.isArray( message.results ) ? message.results : [], selectedIndex: 0, answer: null,
      } };
    }
    if ( message?.type === 'error' ) throw new Error( message.message || 'Find could not produce a result right now.' );
    // `final`, or a plain JSON reply from a backend that didn't stream.
    const response = message?.type === 'final' ? message.response : message;
    return { type: 'final', response: this.applyLocalConversionFallback( response, query ) };
  }

  /** Is this query one thing (an NFL team, a store, a restaurant, a local service)? Answers before the search finishes. */
  detectEntity ( query: string ): Observable<{ entity: FindEntity | null; score?: FindScoreAward }> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    return this.postWithLocalFallback<{ entity: FindEntity | null; score?: FindScoreAward }>( '/find/entity', { query, deviceId: this.deviceId, timeZone: this.userTimeZone(), cardTypes: FIND_CARD_TYPES }, { headers } );
  }

  /** One section of a single-item card; each loads on its own so the card fills in as they arrive. */
  entitySection<T> ( entity: FindEntity, section: FindEntitySection, position?: { latitude: number; longitude: number } | null ): Observable<{ data: T | null }> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    const body = { type: entity.type, league: entity.league, id: entity.id, section, ...( position ? { latitude: position.latitude, longitude: position.longitude } : {} ) };
    return this.postWithLocalFallback<{ data: T | null }>( '/find/entity/section', body, { headers } );
  }

  /** "Ask this store": the store's own 16Ahead Store search. */
  askStore ( slug: string, query: string ): Observable<{ result: FindAskResult | null }> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    return this.postWithLocalFallback<{ result: FindAskResult | null }>( '/find/entity/ask', { slug, query }, { headers } );
  }

  summarize ( payload: { query: string; url: string; title: string } ): Observable<{ answer: string; hours?: FindBusinessHours | null }> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    return this.postWithLocalFallback<{ answer: string; hours?: FindBusinessHours | null }>( '/find/summarize', payload, { headers } );
  }

  followup ( payload: { query: string; followup: string; url: string; title: string; sourceUrls?: string[] } ): Observable<FindFollowupResponse> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    return this.postWithLocalFallback<FindFollowupResponse>( '/find/followup', payload, { headers } );
  }

  /** A short find.taliferro.tech/s/<id> link that previews this result. */
  createShare ( payload: { query: string; title: string; summary?: string; kind?: string; url?: string; displayUrl?: string; imageUrl?: string } ): Observable<{ success: boolean; id: string; url: string }> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    return this.postWithLocalFallback( '/find/share', { ...payload, deviceId: this.deviceId }, { headers } );
  }

  // --- Watch a find. No account: this browser keeps its own random id. ---

  private readonly DEVICE_ID_KEY = 'find.deviceId';
  private memoryDeviceId = '';

  get deviceId (): string {
    try {
      const saved = localStorage.getItem( this.DEVICE_ID_KEY );
      if ( saved ) return saved;
      const created = this.newDeviceId();
      localStorage.setItem( this.DEVICE_ID_KEY, created );
      return created;
    } catch {
      // Private window: watches last for this visit only.
      this.memoryDeviceId ||= this.newDeviceId();
      return this.memoryDeviceId;
    }
  }

  private newDeviceId (): string {
    return typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `web-${ Date.now().toString( 36 ) }-${ Math.random().toString( 36 ).slice( 2 ) }${ Math.random().toString( 36 ).slice( 2 ) }`;
  }

  private watchPost<T> ( path: string, body: Record<string, unknown> ): Observable<T> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    return this.postWithLocalFallback<T>( path, { deviceId: this.deviceId, ...body }, { headers } );
  }

  createWatch ( payload: { query: string; url: string; title: string; queryType?: string; address?: string; phone?: string; game?: FindGameWatch } ): Observable<{ success: boolean; watch: FindWatch }> {
    return this.watchPost( '/find/watches', payload );
  }

  listWatches (): Observable<{ success: boolean; watches: FindWatch[] }> {
    return this.watchPost( '/find/watches/list', {} );
  }

  markWatchesSeen (): Observable<{ success: boolean }> {
    return this.watchPost( '/find/watches/seen', {} );
  }

  removeWatch ( id: string ): Observable<{ success: boolean }> {
    return this.watchPost( '/find/watches/remove', { id } );
  }

  renewWatch ( id: string ): Observable<{ success: boolean; watch: FindWatch }> {
    return this.watchPost( '/find/watches/renew', { id } );
  }

  submitFeedback ( payload: FindFeedbackPayload ): Observable<{ success: boolean; id?: string; score?: FindScoreAward }> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    return this.postWithLocalFallback<{ success: boolean; id?: string; score?: FindScoreAward }>( '/find/feedback', { ...payload, deviceId: this.deviceId, timeZone: this.userTimeZone() }, { headers } );
  }

  /** A comment on a rating already sent (no new rating, no points). */
  addFeedbackComment ( feedbackId: string, comment: string ): Observable<{ success: boolean }> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    return this.postWithLocalFallback<{ success: boolean }>( '/find/feedback', { feedbackId, comment }, { headers } );
  }

  // --- Find Score. Every call is a POST so the device ID never lands in a URL. ---

  private scorePost<T> ( path: string, body: Record<string, unknown> = {} ): Observable<T> {
    return this.devicePost<T>( `/find/score/${ path }`, body );
  }

  private devicePost<T> ( path: string, body: Record<string, unknown> = {} ): Observable<T> {
    const headers = new HttpHeaders().set( 'Authorization', `Bearer ${environment.apiKey}` );
    return this.postWithLocalFallback<T>( path, { deviceId: this.deviceId, ...body }, { headers } );
  }

  scoreProfile (): Observable<{ success: boolean; profile: FindScoreProfile }> {
    return this.scorePost( 'profile' );
  }

  setNickname ( nickname: string ): Observable<{ success: boolean; profile: FindScoreProfile }> {
    return this.scorePost( 'nickname', { nickname } );
  }

  /** Hands the old on-device search count to the backend, once. */
  importAwards ( count: number, badges: { id: string; title: string; icon: string }[] ): Observable<{ success: boolean; profile: FindScoreProfile; award: FindScoreAward }> {
    return this.scorePost( 'import', { count, badges, timeZone: this.userTimeZone() } );
  }

  recoveryCode (): Observable<{ success: boolean; code: string }> {
    return this.scorePost( 'recovery' );
  }

  recoverScore ( code: string ): Observable<{ success: boolean; profile: FindScoreProfile }> {
    return this.scorePost( 'recover', { code } );
  }

  // --- Crews ---

  crews (): Observable<{ success: boolean; crews: FindCrew[] }> {
    return this.devicePost( '/find/crews', { timeZone: this.userTimeZone() } );
  }

  createCrew ( name: string ): Observable<{ success: boolean; crew: FindCrew }> {
    return this.devicePost( '/find/crews/create', { name } );
  }

  previewCrew ( code: string ): Observable<{ success: boolean; crew: { code: string; name: string; memberCount: number } }> {
    return this.devicePost( '/find/crews/preview', { code } );
  }

  joinCrew ( code: string ): Observable<{ success: boolean; crew: FindCrew }> {
    return this.devicePost( '/find/crews/join', { code } );
  }

  leaveCrew ( code: string ): Observable<{ success: boolean }> {
    return this.devicePost( '/find/crews/leave', { code } );
  }

  // --- Daily Find ---

  dailyFind (): Observable<{ success: boolean; daily: FindDailyState }> {
    return this.devicePost( '/find/daily', { timeZone: this.userTimeZone() } );
  }

  startDailyFind ( date: string ): Observable<{ success: boolean; daily: FindDailyState }> {
    return this.devicePost( '/find/daily/start', { date, timeZone: this.userTimeZone() } );
  }

  answerDailyFind ( date: string, choice: number ): Observable<{ success: boolean; daily: FindDailyState }> {
    return this.devicePost( '/find/daily/answer', { date, choice, timeZone: this.userTimeZone() } );
  }

  /** Someone opened a find this person shared (the share link's `ref`). */
  shareOpened ( ref: string ): Observable<{ success: boolean }> {
    return this.scorePost( 'share-opened', { ref } );
  }

  private postWithLocalFallback<T> ( path: string, body: unknown, options: { headers: HttpHeaders; } ): Observable<T> {
    const hostedRequest = () => this.http.post<T>( `${this.apiRoot}${path}`, body, options );

    if ( !this.localApiRoot ) {
      return hostedRequest();
    }

    return this.http.post<T>( `${this.localApiRoot}${path}`, body, options )
      .pipe( catchError( () => hostedRequest() ) );
  }

  /** A text request that reports what has arrived so far (for streamed replies). */
  private postEventsWithLocalFallback ( path: string, body: unknown, headers: HttpHeaders ): Observable<HttpEvent<string>> {
    const request = ( root: string ) => this.http.post( `${root}${path}`, body, { headers, observe: 'events', reportProgress: true, responseType: 'text' } );
    if ( !this.localApiRoot ) return request( this.apiRoot );
    return request( this.localApiRoot ).pipe( catchError( () => request( this.apiRoot ) ) );
  }

  private buildLocalApiRoot (): string | null {
    if ( typeof window === 'undefined' ) return null;
    const host = String( window.location.hostname || '' ).toLowerCase();
    if ( host !== 'localhost' && host !== '127.0.0.1' ) return null;

    const projectId = String( environment.firebaseConfig?.projectId || 'taliferrotech' ).trim() || 'taliferrotech';
    return `http://127.0.0.1:5001/${projectId}/us-central1/api/api`;
  }

  private userTimeZone (): string | null {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
    } catch {
      return null;
    }
  }

  private extractPostalCode ( value: string | null | undefined ): string | null {
    const match = String( value || '' ).match( /(?:^|\s)(\d{5})(?:-\d{4})?(?=\s|$)/ );
    return match?.[1] || null;
  }

  private applyLocalConversionFallback ( response: FindSearchResponse, query: string ): FindSearchResponse {
    if ( response?.queryType === 'conversion' || response?.conversion ) return response;

    const conversion = this.parseLocalConversion( query, response?.answer?.text || '' );
    if ( !conversion ) return response;

    return {
      ...response,
      query,
      normalizedQuery: query,
      queryType: 'conversion',
      conversion,
      results: [],
      selectedIndex: 0
    };
  }

  private parseLocalConversion ( query: string, answerText = '' ): FindConversionResult | null {
    const tokens = String( query || '' ).trim().toLowerCase().split( /\s+(?:to|in|into)\s+/ );
    if ( tokens.length !== 2 ) return null;

    const left = tokens[0].trim().match( /^(-?\d+(?:\.\d+)?)?\s*([a-z]+)$/i );
    const right = tokens[1].trim().match( /^([a-z]+)$/i );
    if ( !left || !right ) return null;

    const input = this.localConversionUnit( left[2] );
    const output = this.localConversionUnit( right[1] );
    if ( !input || !output || input.category !== output.category ) return null;

    const inputAmount = left[1] === undefined ? 1 : Number( left[1] );
    if ( !Number.isFinite( inputAmount ) ) return null;

    let outputAmount: number;
    let rate: number | undefined;
    if ( input.category === 'temperature' ) {
      outputAmount = input.unit === output.unit
        ? inputAmount
        : input.unit === 'fahrenheit'
          ? ( inputAmount - 32 ) * 5 / 9
          : inputAmount * 9 / 5 + 32;
    } else if ( input.category === 'currency' ) {
      const answerAmount = this.extractCurrencyAnswerAmount( answerText, inputAmount, output.unit );
      if ( answerAmount === null ) return null;
      outputAmount = answerAmount;
      rate = outputAmount / inputAmount;
    } else {
      outputAmount = inputAmount * ( input.factor || 1 ) / ( output.factor || 1 );
    }

    return {
      category: input.category,
      inputAmount,
      inputUnit: input.unit,
      inputUnitLabel: input.label,
      outputAmount,
      outputUnit: output.unit,
      outputUnitLabel: output.label,
      rate,
      source: input.category === 'currency' ? 'Find results' : 'Find local conversion'
    };
  }

  private extractCurrencyAnswerAmount ( answerText: string, inputAmount: number, outputUnit: string ): number | null {
    const targetTerms: Record<string, string> = {
      USD: '(?:us\\s*)?dollars?|usd', CAD: 'canadian\\s*dollars?|cad',
      EUR: 'euros?|eur', GBP: 'pounds?|gbp', JPY: '(?:japanese\\s*)?yen|jpy',
      AUD: 'australian\\s*dollars?|aud', CNY: '(?:chinese\\s*)?(?:yuan|renminbi)|cny',
      CHF: 'swiss\\s*francs?|chf', MXN: 'mexican\\s*pesos?|mxn'
    };
    const target = targetTerms[outputUnit];
    if ( target ) {
      const match = String( answerText || '' ).match( new RegExp( `([-+]?\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:${target})`, 'i' ) );
      const targeted = match ? Number( match[1].replace( /,/g, '' ) ) : NaN;
      if ( Number.isFinite( targeted ) && Math.abs( targeted - inputAmount ) > Number.EPSILON ) return targeted;
    }

    const matches = String( answerText || '' ).match( /[-+]?\d[\d,]*(?:\.\d+)?/g ) || [];
    const values = matches
      .map( value => Number( value.replace( /,/g, '' ) ) )
      .filter( value => Number.isFinite( value ) );
    const output = values.reverse().find( value => Math.abs( value - inputAmount ) > Number.EPSILON );
    return output === undefined ? null : output;
  }

  private localConversionUnit ( value: string ): { category: FindConversionCategory; unit: string; label: string; factor?: number } | null {
    const units: Record<string, { category: FindConversionCategory; unit: string; label: string; factor?: number }> = {
      f: { category: 'temperature', unit: 'fahrenheit', label: 'Fahrenheit' },
      fahrenheit: { category: 'temperature', unit: 'fahrenheit', label: 'Fahrenheit' },
      c: { category: 'temperature', unit: 'celsius', label: 'Celsius' },
      celsius: { category: 'temperature', unit: 'celsius', label: 'Celsius' },
      usd: { category: 'currency', unit: 'USD', label: 'US Dollar (USD)' },
      dollar: { category: 'currency', unit: 'USD', label: 'US Dollar (USD)' },
      dollars: { category: 'currency', unit: 'USD', label: 'US Dollar (USD)' },
      cad: { category: 'currency', unit: 'CAD', label: 'Canadian Dollar (CAD)' },
      eur: { category: 'currency', unit: 'EUR', label: 'Euro (EUR)' },
      euro: { category: 'currency', unit: 'EUR', label: 'Euro (EUR)' },
      euros: { category: 'currency', unit: 'EUR', label: 'Euro (EUR)' },
      gbp: { category: 'currency', unit: 'GBP', label: 'British Pound (GBP)' },
      jpy: { category: 'currency', unit: 'JPY', label: 'Japanese Yen (JPY)' },
      yen: { category: 'currency', unit: 'JPY', label: 'Japanese Yen (JPY)' },
      aud: { category: 'currency', unit: 'AUD', label: 'Australian Dollar (AUD)' },
      cny: { category: 'currency', unit: 'CNY', label: 'Chinese Yuan (CNY)' },
      yuan: { category: 'currency', unit: 'CNY', label: 'Chinese Yuan (CNY)' },
      chf: { category: 'currency', unit: 'CHF', label: 'Swiss Franc (CHF)' },
      mxn: { category: 'currency', unit: 'MXN', label: 'Mexican Peso (MXN)' },
      mi: { category: 'distance', unit: 'miles', label: 'Miles', factor: 1.609344 },
      mile: { category: 'distance', unit: 'miles', label: 'Miles', factor: 1.609344 },
      miles: { category: 'distance', unit: 'miles', label: 'Miles', factor: 1.609344 },
      km: { category: 'distance', unit: 'kilometers', label: 'Kilometers', factor: 1 },
      kilometer: { category: 'distance', unit: 'kilometers', label: 'Kilometers', factor: 1 },
      kilometers: { category: 'distance', unit: 'kilometers', label: 'Kilometers', factor: 1 },
      lb: { category: 'weight', unit: 'pounds', label: 'Pounds', factor: 0.45359237 },
      lbs: { category: 'weight', unit: 'pounds', label: 'Pounds', factor: 0.45359237 },
      pound: { category: 'weight', unit: 'pounds', label: 'Pounds', factor: 0.45359237 },
      pounds: { category: 'weight', unit: 'pounds', label: 'Pounds', factor: 0.45359237 },
      kg: { category: 'weight', unit: 'kilograms', label: 'Kilograms', factor: 1 },
      kilogram: { category: 'weight', unit: 'kilograms', label: 'Kilograms', factor: 1 },
      kilograms: { category: 'weight', unit: 'kilograms', label: 'Kilograms', factor: 1 },
      in: { category: 'length', unit: 'inches', label: 'Inches', factor: 0.0254 },
      inch: { category: 'length', unit: 'inches', label: 'Inches', factor: 0.0254 },
      inches: { category: 'length', unit: 'inches', label: 'Inches', factor: 0.0254 },
      ft: { category: 'length', unit: 'feet', label: 'Feet', factor: 0.3048 },
      foot: { category: 'length', unit: 'feet', label: 'Feet', factor: 0.3048 },
      feet: { category: 'length', unit: 'feet', label: 'Feet', factor: 0.3048 },
      m: { category: 'length', unit: 'meters', label: 'Meters', factor: 1 },
      meter: { category: 'length', unit: 'meters', label: 'Meters', factor: 1 },
      meters: { category: 'length', unit: 'meters', label: 'Meters', factor: 1 },
      l: { category: 'volume', unit: 'liters', label: 'Liters', factor: 1 },
      liter: { category: 'volume', unit: 'liters', label: 'Liters', factor: 1 },
      liters: { category: 'volume', unit: 'liters', label: 'Liters', factor: 1 },
      gal: { category: 'volume', unit: 'gallons', label: 'Gallons', factor: 3.785411784 },
      gallon: { category: 'volume', unit: 'gallons', label: 'Gallons', factor: 3.785411784 },
      gallons: { category: 'volume', unit: 'gallons', label: 'Gallons', factor: 3.785411784 }
    };
    return units[value] || null;
  }
}
