import { CommonModule, Location } from '@angular/common';
import { Component, DoCheck, HostListener, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import { FindSwipeDirective } from '../directives/find-swipe.directive';
import { FindAward, FindAwardGroup, FindAwardView, FindAwardsProgress, FindAwardsService } from '../services/find-awards.service';
import { FindBusinessHours, FindBusinessHoursDay, FindBusinessLocation, FindEntity, FindFollowupResponse, FindInstantAnswer, FindWatch, FindConversionCategory, FindConversionResult, FindExperienceService, FindFeedbackRating, FindMovieRatings, FindRankedResult, FindScoreAward, FindSearchResponse, FindSourceType, FindWeatherForecastDay } from '../services/find-experience.service';
import { FindGyroscopeService, GyroTilt } from '../services/find-gyroscope.service';
import { HeadlineFeedsService } from '../services/headline-feeds.service';
import { environment } from '../../environments/environment';
import { AwardBadgeComponent } from '../shared/award-badge/award-badge.component';
import { FindDailyComponent } from './daily/find-daily.component';
import { FindCrewsComponent } from './crews/find-crews.component';
import { FindDailyService } from '../services/find-daily.service';
import { SoundService } from '../services/sound.service';
import { PlatformMenuComponent } from '../shared/platform-menu/platform-menu.component';
import { SeoService } from '../shared/seo.service';
import { Title, Meta } from '@angular/platform-browser';
import { MENU_COMPANY } from '@taliferro/ui/platform/universal-menu.model';
import { AlsoFromUsComponent } from '../shared/also-from-us/also-from-us.component';
import { MarketStripComponent } from '../shared/market-strip/market-strip.component';
import { FindEntityCardComponent } from './entity-card/find-entity-card.component';
import { FindBusinessCardComponent } from './business-card/find-business-card.component';
import { FindShopCardComponent } from './shop-card/find-shop-card.component';
import { FindGameCardComponent } from './game-card/find-game-card.component';
import { FindPlacePageComponent } from './place-page/find-place-page.component';
import { FindWordCardComponent } from './word-card/find-word-card.component';
import { FindGuideCardComponent } from './guide-card/find-guide-card.component';
import { FindHowToCardComponent } from './howto-card/find-howto-card.component';
import { FindTeamVideosComponent } from './team-videos/find-team-videos.component';
import { rememberShareLink } from './share-link';
import { FindRegionCardComponent } from './region-card/find-region-card.component';
import { FindMediaCardComponent } from './media-card/find-media-card.component';
import { FindMusicCardComponent } from './music-card/find-music-card.component';
import { FindCompanyCardComponent } from './company-card/find-company-card.component';
import { FindWelcomeComponent } from './welcome/find-welcome.component';

type FindView = 'search' | 'result' | 'detail' | 'booklet' | 'history' | 'info' | 'awards' | 'daily';

interface FindQuickAction {
  label: string;
  icon: string;
  color: string;
  query: string;
  disabled?: boolean;
  /** Opens another site instead of searching (Shop → TODD Market). */
  href?: string;
}

// One quick action on a result (Read, Copy link, ...). Desktop shows `label`
// in the action bar; phones show `shortLabel` under the icon in a tile row.
interface FindAction {
  key: string;
  label: string;
  shortLabel: string;
  icon: string;
  href?: string;
  copyText?: string;
  /** Runs this search in Find (a guide shop's store page). */
  searchQuery?: string;
}

interface FindPagerTarget {
  label: string;
  title: string;
}

type FindImageState = 'own' | 'fallback' | 'none';

// Great-circle distance in meters (same as the backend's distanceMeters).
function distanceMeters ( from: { latitude: number; longitude: number }, latitude: number, longitude: number ): number {
  const toRadians = ( degrees: number ) => degrees * Math.PI / 180;
  const dLat = toRadians( latitude - from.latitude );
  const dLon = toRadians( longitude - from.longitude );
  const a = Math.sin( dLat / 2 ) ** 2 + Math.cos( toRadians( from.latitude ) ) * Math.cos( toRadians( latitude ) ) * Math.sin( dLon / 2 ) ** 2;
  return 6371000 * 2 * Math.atan2( Math.sqrt( a ), Math.sqrt( 1 - a ) );
}

/** One picture in the Images row under a result. */
interface FindAnswerImage { url: string; image: string; site: string; title: string }

@Component( {
  selector: 'app-find-home',
  standalone: true,
  imports: [ FindGameCardComponent, FindPlacePageComponent, FindEntityCardComponent, FindBusinessCardComponent, FindShopCardComponent, FindWordCardComponent, FindGuideCardComponent, FindHowToCardComponent, FindTeamVideosComponent, FindRegionCardComponent, FindMediaCardComponent, FindMusicCardComponent, FindCompanyCardComponent, MarketStripComponent, AlsoFromUsComponent, CommonModule, FormsModule, RouterModule, FindSwipeDirective, PlatformMenuComponent, AwardBadgeComponent, FindWelcomeComponent, FindDailyComponent, FindCrewsComponent],
  templateUrl: './find-home.component.html',
  styleUrls: ['./find-home.component.css', './find-home.grid.css', './find-home.features.css', './find-home.score.css'],
  // The prerendered "/" always contains the home screen, but a `?query=` or
  // `?q=` link (e.g. a Firefox search shortcut) boots straight into the
  // result view. Hydration never removed the prerendered home screen, so both
  // stacked and the result sat below the fold. Re-render on the client instead.
  host: { ngSkipHydration: 'true' }
} )
export class FindHomeComponent implements OnInit, DoCheck, OnDestroy {
  query = '';
  activeContext = '';
  isLoading = false;
  errorMessage = '';
  result: FindSearchResponse | null = null;
  breadcrumb: string[] = [];
  loadingElapsedMs = 0;
  lastResponseMs = 0;
  /** Results first: cards are showing and Find is still checking their pages. */
  isRefining = false;
  /** "Let me know when it's ready": offered once a search has run 8 seconds. */
  notifyOffer = false;
  notifyWhenReady = false;
  private titleBeforeReady = '';
  searchStage: 'planning' | 'checking' = 'planning';
  checkingPageCount = 0;

  activeView: FindView = 'search';
  /** Guides is a server page; the tab spins until the browser leaves, so a slow start doesn't look like a dead tap. */
  guidesLoading = false;
  // A `q` parameter is the public handoff format used by TODD and other
  // launchers. Those links should open directly into the answer experience,
  // rather than briefly/rendering the full Find landing screen alongside it.
  isForwardedQuery = false;
  resultIndex = 0;
  selectedResultIndex = 0;
  // True while the swipe carousel is showing the backend's own generated
  // answer.text as a slide *before* resultIndex 0, rather than treating it
  // as a replacement for the top-ranked source card.
  viewingGroundedAnswer = false;
  allCards: FindRankedResult[] = [];
  // The full mapped/filtered result set (up to 16), independent of allCards
  // (which stays capped at 10 for the swipeable single-card carousel — a
  // one-at-a-time swipe is a poor fit for "load more"). Only the booklet
  // grid view reveals past the first 10, via gridCards/gridVisibleCount.
  allResults: FindRankedResult[] = [];
  gridVisibleCount = 10;
  // An accessor so every place that changes the current card also updates
  // placeEntity (it's assigned in several places).
  private currentCardValue: FindRankedResult | null = null;
  get currentCard (): FindRankedResult | null {
    return this.currentCardValue;
  }
  set currentCard ( card: FindRankedResult | null ) {
    this.currentCardValue = card;
    this.placeEntity = this.placeEntityFor( card, this.placeEntity );
  }
  /**
   * A restaurant from a "near me" list opens its full page (photos, popular
   * dishes, menu, reviews) for that exact place (Ty, 2026-12-03: the list
   * opened a plain card with no pictures). Null for everything else.
   */
  placeEntity: FindEntity | null = null;
  /** The searcher's position, for the restaurant page's distance. */
  placePosition: { latitude: number; longitude: number } | null = null;
  conversionAmount = 0;
  conversionAmountText = '0';
  conversionOutputAmount: number | null = null;
  conversionInputUnit = '';
  conversionOutputUnit = '';
  conversionRate: number | null = null;
  conversionRateUpdatedAt = '';
  conversionSource = '';
  private conversionBaseInputUnit = '';
  private conversionBaseOutputUnit = '';
  private conversionBaseRate: number | null = null;
  private conversionRates: Record<string, number> = {};
  readonly conversionKeypadDigits = [ '1', '2', '3', '4', '5', '6', '7', '8', '9' ];
  readonly quickActions: FindQuickAction[] = [
    { label: 'News', icon: 'fa-newspaper', color: 'news', query: "Today's News" },
    { label: 'Weather', icon: 'fa-sun', color: 'weather', query: 'weather' },
    { label: 'Sports', icon: 'fa-trophy', color: 'sports', query: 'sports news' },
    { label: 'Conversion', icon: 'fa-arrow-right-arrow-left', color: 'conversion', query: '100 USD to EUR' },
    { label: 'Restaurants', icon: 'fa-utensils', color: 'restaurants', query: 'restaurants near me' },
    // Shop independent stores on TODD Market (replaced the "Events, coming soon" tile).
    { label: 'Shop', icon: 'fa-bag-shopping', color: 'shop', query: '', href: 'https://16ahead.store' },
  ];

  gyroEnabled = false;
  gyroSupported = false;
  highlightedPill = '';

  searchHistory: string[] = [];
  pendingAwardUnlock: FindAward | null = null;
  /** What the shown result's search earned (Find Score). */
  resultAward: FindScoreAward | null = null;
  editingNickname = false;
  nicknameDraft = '';
  nicknameError = '';
  recoveryOpen = false;
  recoveryCode = '';
  recoveryInput = '';
  recoveryMessage = '';
  scoreShareMessage = '';
  /** A crew invite link this visit came from (?crew=<code>), before joining. */
  crewInvite: { code: string; name: string; memberCount: number } | null = null;
  crewInviteMessage = '';
  readonly year = new Date().getFullYear();
  readonly company = MENU_COMPANY;
  readonly appVersion = String( environment.VERSION || '' ).trim();
  private readonly brokenImageUrls = new Set<string>();
  readonly feedbackRatings: Array<{ value: FindFeedbackRating; label: string }> = [
    { value: 'excellent', label: 'Excellent' },
    { value: 'good', label: 'Good' },
    { value: 'fair', label: 'Fair' },
    { value: 'poor', label: 'Poor' },
  ];
  copiedActionKey = '';
  private feedbackSentFor = '';
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;
  private backspaceTimer: ReturnType<typeof setTimeout> | null = null;
  private backspaceLongPressed = false;
  // Logo colours, cycled across the pager's progress segments.
  private readonly logoColors = [ 'var(--blue)', 'var(--cyan)', 'var(--yellow)', 'var(--pink)', 'var(--violet)' ];

  private readonly HISTORY_KEY = 'find-history';
  private readonly HISTORY_MAX = 20;
  private readonly tiltToPillIndex: Partial<Record<GyroTilt, number>> = {
    left: 0, right: 1, up: 2, down: 3
  };

  private lastKnownPosition: { latitude: number; longitude: number } | null = null;
  // "Use my location" on the Info tab: off by default. When on, every search
  // sends the position (distances for named businesses, sunrise/sunset);
  // when off, only "near me" and bare weather searches ask for it.
  private readonly LOCATION_SETTING_KEY = 'find.useLocation';
  useLocationEverywhere = this.readLocationSetting();
  locationSettingNote = '';
  locationDistancesLoading = false;
  locationDistancesNote = '';
  // "Ask about this result": one follow-up at a time, tied to the card it was asked on.
  followupText = '';
  followupLoading = false;
  private followup: { question: string; response: FindFollowupResponse; cardKey: string } | null = null;
  // "Watch a find". Only fetched once this browser has watched something,
  // so ordinary visits make no extra request.
  private readonly HAS_WATCHES_KEY = 'find.hasWatches';
  watches: FindWatch[] = [];
  watchBusy = false;
  watchMessage = '';
  /** Changed watches stay highlighted for the visit they were first seen on. */
  highlightedWatchIds = new Set<string>();
  private readonly OPEN_NOW_PATTERN = /\b(?:open\s+(?:right\s+)?now|currently\s+open)\b/i;
  // "Where should we go eat?" is a restaurants-near-me search (same rule as the backend's placesSearch.service).
  private readonly EAT_OUT_PATTERN = /^(?:so\s+|ok(?:ay)?\s+|hey\s+)?(?:where\s+(?:should|can|could|do|shall|would)\s+(?:i|we|you)\s+(?:go\s+(?:to\s+)?)?(?:eat|grab\s+(?:a\s+bite|food|something)|get\s+(?:food|something\s+to\s+eat))|where\s+to\s+(?:go\s+)?eat|(?:what'?s|what\s+is|any)\s+(?:a\s+)?(?:good\s+)?(?:place|spot|somewhere)s?\s+to\s+eat|(?:good\s+)?(?:places?|spots?|somewhere)\s+to\s+eat|i'?m\s+(?:so\s+)?hungry|what\s+should\s+(?:i|we)\s+(?:eat|have)\s+for\s+(?:breakfast|brunch|lunch|dinner))(?:\s+(?:for\s+)?(?:breakfast|brunch|lunch|dinner))?(?:\s+(?:today|tonight|now|right\s+now))?\s*[?.!]*$/i;
  private readonly NEAR_ME_PATTERN = /\b(?:near me|nearby|near here|close(?:st)? to me|close by|around here|by me|in my area|in my neighborhood|in my zip\s*code|in my zipcode|in my zip)\b/i;
  private readonly LOCATIONLESS_WEATHER_PATTERN = /^(?:(?:what'?s|what is|how'?s|how is|the)\s+)?(?:weather|forecast|temperature)(?:\s+(?:like|today|tomorrow|tonight|right now|currently|this week|this weekend|now))?[?.!]*$/i;

  private gyroHoldTimer: ReturnType<typeof setTimeout> | null = null;
  private loadingTimer: ReturnType<typeof setInterval> | null = null;
  private loadingStartedAtMs: number | null = null;
  private readonly GYRO_HOLD_MS = 1500;
  private routeSub?: Subscription;
  private gyroSub?: Subscription;
  private summarySub?: Subscription;
  // Single-item results: when the query names one thing (an NFL team, a
  // store, a restaurant, a local service), one rich card shows instead of
  // the list, as soon as the backend recognizes it, while the normal search
  // keeps running behind it.
  entity: FindEntity | null = null;
  entityDismissed = false;
  /** Where the visitor is, for a business card's nearest location (null: not shared). */
  entityPosition: { latitude: number; longitude: number } | null = null;
  private entitySub?: Subscription;
  // Bumped on each search, so a slow headline merge never shows an older search.
  private searchId = 0;

  constructor (
    private readonly findExperienceService: FindExperienceService,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly gyroscope: FindGyroscopeService,
    private readonly awardsService: FindAwardsService,
    readonly dailyService: FindDailyService,
    private readonly sound: SoundService,
    private readonly title: Title,
    private readonly meta: Meta,
    private readonly seo: SeoService,
    private readonly headlineFeeds: HeadlineFeedsService,
    private readonly location: Location
  ) { }

  ngOnInit (): void {
    // index.html ships the homepage's title/meta/canonical as static
    // defaults, but the Help and About pages overwrite them via Title/Meta/
    // SeoService when visited — restore the defaults here so a client-side
    // navigation back to Home (no full page reload) doesn't leave those
    // pages' metadata stuck in place.
    this.title.setTitle( 'Find — Search that starts with the right result | 16Ahead' );
    this.meta.updateTag( { name: 'description', content: 'Find is 16Ahead\'s visual search experience: the best-weighted result first, not ten blue links, backed by authoritative sources, curated Taliferro knowledge, and the web. Free, no account required.' } );
    this.meta.updateTag( { property: 'og:title', content: '16Ahead Find' } );
    this.meta.updateTag( { property: 'og:description', content: 'One strong result, not a list of 30,000 links.' } );
    this.meta.updateTag( { property: 'og:url', content: 'https://find.16ahead.com/' } );
    this.meta.updateTag( { name: 'twitter:title', content: '16Ahead Find' } );
    this.meta.updateTag( { name: 'twitter:description', content: 'One strong result, not a list of 30,000 links.' } );
    this.seo.setCanonical( 'https://find.16ahead.com/' );

    this.gyroSupported = this.gyroscope.isSupported;
    this.loadHistory();
    if ( this.readFlag( this.HAS_WATCHES_KEY ) ) this.refreshWatches();
    // So the Daily Find button can say "Played today" once it's answered.
    this.dailyService.load().subscribe();

    this.routeSub = this.route.queryParamMap.subscribe( ( params ) => {
      // Support both the app's internal `query` parameter and browser search
      // shortcuts such as Firefox, which use the conventional `q` parameter.
      // `findQuery` is the home form's input name: a search submitted before
      // the app boots falls back to a native GET with that parameter.
      const next = String( params.get( 'query' ) || params.get( 'q' ) || params.get( 'findQuery' ) || '' ).trim();
      const nextContext = String( params.get( 'context' ) || '' ).trim();
      const requestedView = params.get( 'view' );
      this.isForwardedQuery = params.has( 'q' ) && !params.has( 'query' );
      // Find Score: someone opened a find (or a score) this person shared.
      this.creditShareOpen( params.get( 'ref' ) );
      this.seo.setIndexable( !next );
      if ( next ) {
        this.query = next;
        this.activeContext = nextContext;
        // Set the view before starting the async search so a forwarded link
        // never presents the landing shell as part of the result page.
        this.activeView = 'result';
        this.syncBreadcrumb();
        this.runSearch( next, false, nextContext );
        return;
      }
      this.result = null;
      this.updateCards();
      this.breadcrumb = [];
      this.query = '';
      this.activeContext = '';
      this.activeView = 'search';
      if ( requestedView === 'history' || requestedView === 'info' ) {
        this.activeView = requestedView;
      }
      // A friend's score link (find.16ahead.com/p/<code>): "See how you'd score".
      if ( params.get( 'score' ) === '1' ) this.setView( 'awards' );
      // A shared Daily Find result: "Can you beat it?"
      if ( params.get( 'daily' ) === '1' ) this.setView( 'daily' );
      // A crew invite link: "Join Family on Find?"
      this.showCrewInvite( params.get( 'crew' ) );
      this.selectedResultIndex = 0;
    } );
  }

  ngOnDestroy (): void {
    this.cancelAddressShare();
    this.clearNotifyOffer();
    this.routeSub?.unsubscribe();
    this.gyroSub?.unsubscribe();
    this.summarySub?.unsubscribe();
    this.entitySub?.unsubscribe();
    this.gyroscope.disable();
    this.clearGyroTimer();
    this.stopLoadingTimer();
    if ( this.copiedTimer !== null ) clearTimeout( this.copiedTimer );
    this.cancelBackspacePress();
  }

  // Back from Guides restores this page from the browser's cache with the spinner still on.
  @HostListener( 'window:pageshow' )
  onPageShow (): void {
    this.guidesLoading = false;
  }

  openGuides ( event: MouseEvent ): void {
    if ( event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ) return;
    this.guidesLoading = true;
  }

  // ← / → step through results, the same as the pager's Previous / Next.
  @HostListener( 'document:keydown', [ '$event' ] )
  onDocumentKeydown ( event: KeyboardEvent ): void {
    if ( event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' ) return;
    if ( event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ) return;
    if ( ( this.activeView !== 'result' && this.activeView !== 'detail' ) || !this.result || this.isLoading || this.pendingAwardUnlock || this.showEntityCard ) return;
    const target = event.target as HTMLElement | null;
    if ( target?.closest?.( 'input, textarea, select, [contenteditable="true"]' ) ) return;
    event.preventDefault();
    if ( event.key === 'ArrowLeft' ) this.onPreviousResult();
    else this.onNextResult();
  }

  onSubmit (): void {
    const q = String( this.query || '' ).trim();
    if ( !q ) return;
    this.activeContext = '';
    this.syncBreadcrumb();
    this.resultIndex = 0;
    this.selectedResultIndex = 0;
    this.navigate( q, null );
  }

  private get followupCardKey (): string {
    return this.isGroundedAnswerSlide ? 'answer' : String( this.currentCard?.url || '' );
  }

  get currentFollowup (): { question: string; response: FindFollowupResponse } | null {
    return this.followup && this.followup.cardKey === this.followupCardKey ? this.followup : null;
  }

  submitFollowup (): void {
    const question = this.followupText.trim();
    if ( !question || this.followupLoading ) return;
    const grounded = this.isGroundedAnswerSlide;
    const references = this.questionReferences.map( ref => ref.url );
    const query = String( this.result?.query || this.query || '' ).trim();
    const cardKey = this.followupCardKey;
    this.followupLoading = true;
    this.findExperienceService.followup( {
      query,
      followup: question,
      url: grounded ? references[0] || '' : String( this.currentCard?.url || '' ),
      title: grounded ? this.currentQuestionTitle : String( this.currentCard?.title || '' ),
      sourceUrls: grounded ? references.slice( 1 ) : [],
    } ).subscribe( {
      next: ( response ) => {
        this.followupLoading = false;
        this.followupText = '';
        // Asking for something other than this result runs that search instead.
        if ( response.mode === 'search' && response.searchQuery ) {
          this.runFollowupSearch( response.searchQuery );
          return;
        }
        this.followup = { question, response, cardKey };
      },
      error: () => {
        this.followupLoading = false;
        this.followup = {
          question, cardKey,
          response: { success: false, mode: 'answer', answered: false, answer: '', sources: [], searchQuery: `${ query } ${ question }`.trim() },
        };
      },
    } );
  }

  searchFollowup (): void {
    const searchQuery = this.currentFollowup?.response.searchQuery;
    if ( searchQuery ) this.runFollowupSearch( searchQuery );
  }

  clearFollowup (): void {
    this.followup = null;
  }

  /** "See denturists near Vancouver, BC": that list is its own search. */
  openLocalOffer ( searchQuery: string ): void {
    this.activeContext = '';
    this.runFollowupSearch( searchQuery );
  }

  private runFollowupSearch ( searchQuery: string ): void {
    this.followup = null;
    this.query = searchQuery;
    this.onSubmit();
  }

  /** Nearby results: re-run the search for places open right now, or back. */
  get isOpenNowSearch (): boolean {
    return this.OPEN_NOW_PATTERN.test( String( this.result?.query || '' ) );
  }

  toggleOpenNow (): void {
    const current = String( this.result?.query || this.query || '' ).trim();
    if ( !current ) return;
    const next = this.isOpenNowSearch
      ? current.replace( this.OPEN_NOW_PATTERN, '' ).replace( /\s+/g, ' ' ).trim()
      : `${ current } open now`;
    this.query = next;
    this.onSubmit();
  }

  async setUseLocationEverywhere ( enabled: boolean ): Promise<void> {
    this.locationSettingNote = '';
    if ( !enabled ) {
      this.useLocationEverywhere = false;
      this.writeLocationSetting( false );
      return;
    }
    // Ask now, so the browser's prompt follows the tap rather than a later search.
    const position = await this.requestPosition();
    this.useLocationEverywhere = !!position;
    this.writeLocationSetting( !!position );
    if ( !position ) this.locationSettingNote = 'Location is blocked or unavailable. Allow it for this site in your browser settings, then try again.';
  }

  private readLocationSetting (): boolean {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem( this.LOCATION_SETTING_KEY ) === 'on';
    } catch {
      return false;
    }
  }

  private writeLocationSetting ( enabled: boolean ): void {
    try {
      if ( enabled ) localStorage.setItem( this.LOCATION_SETTING_KEY, 'on' );
      else localStorage.removeItem( this.LOCATION_SETTING_KEY );
    } catch { /* private window: the setting lasts for this visit only */ }
  }

  onQuickActionClick ( action: FindQuickAction ): void {
    if ( action.disabled ) return;
    if ( action.href ) {
      this.openExternal( action.href );
      return;
    }
    this.query = action.query;
    this.activeContext = '';
    this.syncBreadcrumb();
    this.resultIndex = 0;
    this.selectedResultIndex = 0;
    this.navigate( action.query, null );
  }

  /** Leaves Find for another Taliferro site (a seam for tests). */
  openExternal ( url: string ): void {
    window.location.href = url;
  }

  onQueryInput (): void {
    const typedQuery = String( this.query || '' ).trim();
    const displayedQuery = String( this.result?.query || '' ).trim();
    if ( typedQuery === displayedQuery ) return;

    // Keep the compact search in place while the user starts a new search.
    // Clearing the result here makes the old answer disappear immediately.
    this.summarySub?.unsubscribe();
    this.result = null;
    this.updateCards();
    this.errorMessage = '';
    this.activeContext = '';
    this.activeView = 'result';
    this.resultIndex = 0;
    this.selectedResultIndex = 0;
  }

  onResultQueryChange ( value: string ): void {
    this.query = value;
    this.onQueryInput();
  }

  resetToSearch (): void {
    this.summarySub?.unsubscribe();
    this.clearEntity();
    this.result = null;
    this.updateCards();
    this.breadcrumb = [];
    this.query = '';
    this.activeContext = '';
    this.activeView = 'search';
    this.highlightedPill = '';
    this.resultIndex = 0;
    this.selectedResultIndex = 0;
    this.router.navigate( [], {
      relativeTo: this.route,
      queryParams: {},
      queryParamsHandling: 'replace'
    } );
  }

  // Share opens a small panel: the short link is made first, then Share… and
  // Copy link are each their own tap, because browsers only allow the share
  // sheet and the clipboard straight after a tap, not after a network wait.
  sharePanel: { title: string; url: string; loading: boolean; copied: boolean } | null = null;

  get canShareNatively (): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  }

  /** What a share of the current result says (the Share button and the address bar use the same). */
  private get sharePayload (): { query: string; title: string; summary: string; kind?: string; url?: string; displayUrl?: string; imageUrl?: string } | null {
    const card = this.currentCard;
    const query = String( this.result?.query || this.query || '' ).trim();
    if ( !this.result || !query || this.isWeatherMode ) return null;
    // An entity page (artist, team, shop…) is about the entity, not the top web link under it.
    if ( this.showEntityCard && this.entity?.name ) {
      const details = this.entityShareDetails?.entityId === this.entity.id ? this.entityShareDetails : null;
      const image = details?.imageUrl || String( this.entity.logoUrl || '' );
      return {
        query,
        title: this.entity.name,
        summary: String( details?.summary || '' ).replace( /<[^>]+>/g, '' ).slice( 0, 300 ),
        kind: String( this.entity.label || '' ).trim() || undefined,
        url: this.entity.website || undefined,
        imageUrl: /^https:\/\//i.test( image ) ? image : undefined,
      };
    }
    const title = this.isInstantMode ? `${ this.instant?.title }: ${ this.instant?.value }`
      : this.isConversionMode ? this.conversionResultText || query
      : this.isQuestionMode ? this.currentQuestionTitle || query
      : this.currentBusinessName || String( card?.title || query );
    const summary = this.isInstantMode ? String( this.instant?.detail || '' )
      : this.isConversionMode ? ''
      : String( this.currentAnswerText || card?.summary || '' ).replace( /<[^>]+>/g, '' ).slice( 0, 300 );
    // What the result is ("Artist", "Restaurant"), for the small line on its preview card.
    const kind = this.showEntityCard ? String( this.entity?.label || '' ).trim() || undefined : undefined;
    return {
      query, title, summary, kind,
      url: card?.url, displayUrl: card?.displayUrl,
      imageUrl: this.currentOwnImage || undefined,
    };
  }

  shareResult (): void {
    const payload = this.sharePayload;
    if ( !payload ) return;
    // Until the short link is ready, sharing still works with a plain link.
    const fallbackUrl = `https://find.16ahead.com/?query=${ encodeURIComponent( payload.query ) }`;
    this.sharePanel = { title: payload.title, url: fallbackUrl, loading: true, copied: false };
    this.findExperienceService.createShare( payload ).subscribe( {
      next: ( share ) => { if ( this.sharePanel ) this.sharePanel = { ...this.sharePanel, url: share.url || fallbackUrl, loading: false }; },
      error: () => { if ( this.sharePanel ) this.sharePanel = { ...this.sharePanel, loading: false }; },
    } );
  }

  // --- Shareable address bar ---
  // Once a plain result page has rendered, its short link replaces
  // /?query=… in the address bar (replaceState: no navigation, Back still
  // works), so a link copied from there previews as the result's card. In
  // the background, once per result, after the page has settled; any
  // failure just leaves the address as it was. See share-link.ts.

  // Photo and summary an entity card has loaded, for its share card.
  private entityShareDetails: { entityId: string; summary: string; imageUrl: string } | null = null;

  onEntityShareDetails ( details: { summary: string; imageUrl: string } ): void {
    if ( !this.entity ) return;
    this.entityShareDetails = { entityId: this.entity.id, ...details };
    // A link already in the address bar gets the fuller card too (same id; the backend redraws it).
    const query = String( this.query || '' ).trim();
    if ( query && this.addressShareTimer === null && this.addressShares.size ) this.swapToShareLink( query, this.searchId, true );
  }

  private addressShareTimer: ReturnType<typeof setTimeout> | null = null;
  // Result key (query|url) -> its short link path ('' while being made).
  private readonly addressShares = new Map<string, string>();

  private scheduleAddressShare ( query: string ): void {
    this.cancelAddressShare();
    if ( typeof window === 'undefined' ) return;
    const searchId = this.searchId;
    this.addressShareTimer = setTimeout( () => {
      this.addressShareTimer = null;
      const run = () => this.swapToShareLink( query, searchId );
      const idle = ( window as Window & { requestIdleCallback?: ( fn: () => void, options?: { timeout: number } ) => number } ).requestIdleCallback;
      if ( typeof idle === 'function' ) idle.call( window, run, { timeout: 3000 } );
      else run();
    }, 2500 );
  }

  private cancelAddressShare (): void {
    if ( this.addressShareTimer !== null ) clearTimeout( this.addressShareTimer );
    this.addressShareTimer = null;
  }

  private swapToShareLink ( query: string, searchId: number, onShareLink = false ): void {
    if ( !( onShareLink ? searchId === this.searchId && this.isOnShareLink() : this.isAddressShareable( query, searchId ) ) ) return;
    const payload = this.sharePayload;
    if ( !payload ) return;
    // The image and summary are part of the key, so a card that loads its photo later updates the same link's card.
    const key = `${ payload.query.toLowerCase() }|${ payload.url || '' }|${ payload.imageUrl || '' }|${ payload.summary.length }`;
    const known = this.addressShares.get( key );
    if ( known ) {
      this.replaceAddress( known, query, searchId );
      return;
    }
    if ( known === '' ) return;
    this.addressShares.set( key, '' );
    this.findExperienceService.createShare( payload ).subscribe( {
      next: ( share ) => {
        const path = this.shareLinkPath( share?.url );
        if ( !path || !share?.id ) {
          this.addressShares.delete( key );
          return;
        }
        this.addressShares.set( key, path );
        rememberShareLink( share.id, query );
        this.replaceAddress( path, query, searchId );
      },
      error: () => { this.addressShares.delete( key ); },
    } );
  }

  private isOnShareLink (): boolean {
    try { return /^\/s\/[0-9A-Za-z]{10}$/.test( window.location.pathname ); } catch { return false; }
  }

  /** Only a plain, finished result page: "/" with just its query (and a ref), nothing refined or location-based. */
  private isAddressShareable ( query: string, searchId: number ): boolean {
    if ( typeof window === 'undefined' || searchId !== this.searchId ) return false;
    if ( this.activeView !== 'result' || this.isLoading || this.isRefining || !this.result ) return false;
    if ( this.activeContext || this.isWeatherMode || String( this.query || '' ).trim() !== query ) return false;
    try {
      const url = new URL( window.location.href );
      if ( url.pathname !== '/' ) return false;
      const current = String( url.searchParams.get( 'query' ) || url.searchParams.get( 'q' ) || url.searchParams.get( 'findQuery' ) || '' ).trim();
      if ( current !== query ) return false;
      const allowed = new Set( [ 'query', 'q', 'findQuery', 'ref' ] );
      return Array.from( url.searchParams.keys() ).every( name => allowed.has( name ) );
    } catch {
      return false;
    }
  }

  /** "/s/<id>?r=<code>" from the short link the API returns. */
  private shareLinkPath ( link: string | undefined ): string {
    try {
      const url = new URL( String( link || '' ) );
      return /^\/s\/[0-9A-Za-z]{10}$/.test( url.pathname ) ? `${ url.pathname }${ url.search }` : '';
    } catch {
      return '';
    }
  }

  private replaceAddress ( path: string, query: string, searchId: number ): void {
    // The page may have moved on while the link was being made.
    if ( !this.isAddressShareable( query, searchId ) ) return;
    const [ pathname, search = '' ] = path.split( '?' );
    this.location.replaceState( pathname, search, this.location.getState() );
  }

  async shareNatively (): Promise<void> {
    if ( !this.sharePanel ) return;
    try {
      await navigator.share( { title: this.sharePanel.title, url: this.sharePanel.url } );
      this.sharePanel = null;
    } catch { /* cancelled */ }
  }

  async copyShareLink (): Promise<void> {
    if ( !this.sharePanel ) return;
    try {
      await navigator.clipboard.writeText( this.sharePanel.url );
      this.sharePanel = { ...this.sharePanel, copied: true };
    } catch { /* clipboard blocked; the link is still shown to select */ }
  }

  closeSharePanel (): void {
    this.sharePanel = null;
  }

  // --- Watch a find ---

  get canWatch (): boolean {
    return !!this.result && !!this.currentCard && !this.isConversionMode && !this.isInstantMode
      && !this.isWeatherMode && !this.isMovieMode && !this.isQuestionMode;
  }

  get currentWatch (): FindWatch | null {
    const query = String( this.result?.query || '' ).trim();
    const url = String( this.currentCard?.url || '' ).trim();
    return this.watches.find( watch => watch.query === query && watch.url === url ) || null;
  }

  get changedWatchCount (): number {
    return this.watches.filter( watch => watch.changed ).length;
  }

  toggleWatch (): void {
    if ( this.watchBusy || !this.currentCard ) return;
    this.watchMessage = '';
    const existing = this.currentWatch;
    this.watchBusy = true;
    if ( existing ) {
      this.findExperienceService.removeWatch( existing.id ).subscribe( {
        next: () => { this.watchBusy = false; this.watches = this.watches.filter( watch => watch.id !== existing.id ); },
        error: () => { this.watchBusy = false; this.watchMessage = 'Find couldn’t stop watching right now.'; },
      } );
      return;
    }
    this.findExperienceService.createWatch( {
      query: String( this.result?.query || '' ).trim(),
      url: String( this.currentCard.url || '' ).trim(),
      title: this.currentBusinessName || String( this.currentCard.title || '' ),
      queryType: this.result?.queryType,
      address: this.currentBusinessAddress || undefined,
      phone: this.currentBusinessPhone || undefined,
    } ).subscribe( {
      next: ( { watch } ) => {
        this.watchBusy = false;
        this.watches = [ watch, ...this.watches.filter( item => item.id !== watch.id ) ];
        this.writeFlag( this.HAS_WATCHES_KEY, true );
        this.watchMessage = `Watching. Find checks it ${ this.watchCadence( watch ) } and shows changes in History.`;
      },
      error: ( err ) => {
        this.watchBusy = false;
        this.watchMessage = err?.error?.message || 'Find couldn’t start watching right now.';
      },
    } );
  }

  refreshWatches ( markSeen = false ): void {
    this.findExperienceService.listWatches().subscribe( {
      next: ( { watches } ) => {
        this.watches = watches || [];
        if ( !this.watches.length ) this.writeFlag( this.HAS_WATCHES_KEY, false );
        if ( markSeen && this.changedWatchCount ) {
          this.watches.filter( watch => watch.changed ).forEach( watch => this.highlightedWatchIds.add( watch.id ) );
          this.findExperienceService.markWatchesSeen().subscribe( {
            next: () => { this.watches = this.watches.map( watch => ( { ...watch, changed: false } ) ); },
            error: () => { /* the badge just stays until next time */ },
          } );
        }
      },
      error: () => { /* keep whatever we already had */ },
    } );
  }

  openWatch ( watch: FindWatch ): void {
    this.query = watch.query;
    this.onSubmit();
  }

  removeWatchItem ( watch: FindWatch ): void {
    this.findExperienceService.removeWatch( watch.id ).subscribe( {
      next: () => { this.watches = this.watches.filter( item => item.id !== watch.id ); },
      error: () => { /* leave it listed */ },
    } );
  }

  renewWatchItem ( watch: FindWatch ): void {
    this.findExperienceService.renewWatch( watch.id ).subscribe( {
      next: ( { watch: renewed } ) => { this.watches = this.watches.map( item => item.id === renewed.id ? renewed : item ); },
      error: () => { /* leave it as it was */ },
    } );
  }

  watchKindLabel ( watch: FindWatch ): string {
    return { price: 'Price', hours: 'Hours', topic: 'New results', page: 'Page', game: 'Game' }[watch.kind] || 'Watching';
  }

  watchStatus ( watch: FindWatch ): string {
    if ( watch.kind === 'game' && watch.expired ) return watch.lastChange?.summary || 'Game over';
    if ( watch.expired ) return 'Watch ended';
    if ( watch.lastChange ) return `${ watch.lastChange.summary } · ${ this.relativeTime( new Date( watch.lastChange.at ).toISOString() ) }`;
    if ( watch.lastCheckedAt ) return `No changes yet · checked ${ this.relativeTime( new Date( watch.lastCheckedAt ).toISOString() ) }`;
    return 'First check coming up';
  }

  watchDaysLeft ( watch: FindWatch ): number {
    return Math.max( 0, Math.ceil( ( watch.expiresAt - Date.now() ) / 86400000 ) );
  }

  private watchCadence ( watch: FindWatch ): string {
    if ( watch.kind === 'game' ) return 'every few minutes during the game';
    return watch.kind === 'hours' || watch.kind === 'page' ? 'twice a day' : 'every few hours';
  }

  private readFlag ( key: string ): boolean {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem( key ) === 'on';
    } catch {
      return false;
    }
  }

  private writeFlag ( key: string, on: boolean ): void {
    try {
      if ( on ) localStorage.setItem( key, 'on' );
      else localStorage.removeItem( key );
    } catch { /* private window */ }
  }

  setView ( view: FindView ): void {
    if ( view === 'history' && this.readFlag( this.HAS_WATCHES_KEY ) ) this.refreshWatches( true );
    if ( view === 'booklet' && ( !this.result || this.isWeatherMode || this.isMovieMode || this.isInstantMode ) ) return;
    if ( view === 'booklet' && this.activeView === 'booklet' ) {
      this.activeView = 'result';
      return;
    }
    this.activeView = view;
    if ( view === 'awards' ) this.awardsService.refresh().subscribe();
  }

  get isResultView (): boolean {
    return this.activeView === 'result' || this.activeView === 'detail' || this.activeView === 'booklet';
  }

  get isQuestionMode (): boolean {
    return this.result?.queryType === 'question';
  }

  get isPersonSearch (): boolean {
    return this.result?.queryType === 'person';
  }

  get isWeatherMode (): boolean {
    return this.result?.queryType === 'weather';
  }

  get isConversionMode (): boolean {
    return this.result?.queryType === 'conversion' && !!this.result?.conversion;
  }

  get isInstantMode (): boolean {
    return this.result?.queryType === 'instant' && !!this.result?.instant;
  }

  get instant (): FindInstantAnswer | null {
    return this.result?.instant || null;
  }

  /** "Why this result" line for the current card. */
  get currentReasons (): string[] {
    return this.currentCard?.reasons || [];
  }

  private placeEntityFor ( card: FindRankedResult | null, previous: FindEntity | null ): FindEntity | null {
    if ( card?.entityType !== 'restaurant' || !card.placeId ) return null;
    const id = `place:${ card.placeId }`;
    // Same place: keep the same object so the page doesn't reload.
    if ( previous?.id === id ) return previous;
    this.placePosition = this.lastKnownPosition;
    const website = /google\.com\/maps/i.test( card.url || '' ) ? '' : card.url || '';
    return { type: 'restaurant', label: card.summary || 'Restaurant', id, name: card.title, logoUrl: null, website };
  }

  get isLocalMode (): boolean {
    return this.result?.queryType === 'local';
  }

  get isMovieMode (): boolean {
    return this.result?.queryType === 'movie' && !!this.result?.movieRatings;
  }

  get movieRatings (): FindMovieRatings | null {
    return this.result?.movieRatings || null;
  }

  get conversion (): FindConversionResult | null {
    return this.result?.conversion || null;
  }

  get conversionCategory (): FindConversionCategory | null {
    return this.conversion?.category || null;
  }

  get conversionUnitOptions (): Array<{ value: string; label: string }> {
    // Backend unit conversions list every unit in their category.
    if ( this.conversion?.unitOptions?.length ) return this.conversion.unitOptions;
    const options: Record<string, Array<{ value: string; label: string }>> = {
      currency: [
        { value: 'USD', label: 'US Dollar (USD)' }, { value: 'CAD', label: 'Canadian Dollar (CAD)' },
        { value: 'EUR', label: 'Euro (EUR)' }, { value: 'GBP', label: 'British Pound (GBP)' },
        { value: 'JPY', label: 'Japanese Yen (JPY)' }, { value: 'AUD', label: 'Australian Dollar (AUD)' },
        { value: 'CNY', label: 'Chinese Yuan (CNY)' }, { value: 'CHF', label: 'Swiss Franc (CHF)' },
        { value: 'MXN', label: 'Mexican Peso (MXN)' },
      ],
      temperature: [ { value: 'F', label: 'Fahrenheit (°F)' }, { value: 'C', label: 'Celsius (°C)' } ],
      distance: [ { value: 'mi', label: 'Miles' }, { value: 'km', label: 'Kilometers' } ],
      weight: [ { value: 'lb', label: 'Pounds' }, { value: 'kg', label: 'Kilograms' } ],
      length: [ { value: 'in', label: 'Inches' }, { value: 'cm', label: 'Centimeters' }, { value: 'ft', label: 'Feet' }, { value: 'm', label: 'Meters' } ],
      volume: [ { value: 'gal', label: 'US Gallons' }, { value: 'l', label: 'Liters' } ],
    };
    return options[String( this.conversionCategory || '' )] || [];
  }

  get awardGroups (): FindAwardGroup[] {
    return this.awardsService.groups;
  }

  get scoreProfile () {
    return this.awardsService.profile;
  }

  get rankPercent (): number {
    return this.awardsService.rankPercent;
  }

  /** "+12 points" under a result, when that search earned some. */
  get resultPoints (): number {
    return this.resultAward?.points || 0;
  }

  startNicknameEdit (): void {
    this.nicknameDraft = this.scoreProfile?.hasNickname ? this.scoreProfile.nickname : '';
    this.nicknameError = '';
    this.editingNickname = true;
  }

  saveNickname (): void {
    const name = this.nicknameDraft.trim();
    if ( !name ) return;
    this.nicknameError = '';
    this.awardsService.setNickname( name ).subscribe( {
      next: () => { this.editingNickname = false; },
      error: ( err ) => { this.nicknameError = err?.error?.message || 'That nickname didn’t save. Try again.'; },
    } );
  }

  showRecoveryCode (): void {
    this.recoveryMessage = '';
    this.awardsService.recoveryCode().subscribe( {
      next: ( code ) => { this.recoveryCode = code; },
      error: () => { this.recoveryMessage = 'Couldn’t load your code. Try again.'; },
    } );
  }

  recoverScore (): void {
    const code = this.recoveryInput.trim();
    if ( !code ) return;
    this.recoveryMessage = '';
    this.awardsService.recover( code ).subscribe( {
      next: ( profile ) => {
        this.recoveryInput = '';
        this.recoveryOpen = false;
        this.recoveryMessage = `Welcome back, ${ profile.nickname }.`;
      },
      error: ( err ) => { this.recoveryMessage = err?.error?.message || 'That code didn’t match a score.'; },
    } );
  }

  /** "Share my score": a square card image plus the score link. */
  async shareScore (): Promise<void> {
    const profile = this.scoreProfile;
    if ( !profile ) return;
    const text = `${ profile.nickname } · ${ profile.rank.name } · ${ profile.score.toLocaleString( 'en-US' ) } on Find${ profile.streak.count > 1 ? ` · ${ profile.streak.count }-day streak` : '' }${ profile.weekTop ? ` · Top ${ profile.weekTop }% this week` : '' }`;
    const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { canShare?: ( data: ShareData ) => boolean } : null;
    try {
      const file = await this.scoreCardFile( profile );
      if ( file && nav?.canShare?.( { files: [ file ] } ) ) {
        await nav.share( { files: [ file ], title: 'My Find Score', text: `${ text }\n${ profile.shareUrl }` } );
        return;
      }
      if ( nav?.share ) {
        await nav.share( { title: 'My Find Score', text, url: profile.shareUrl } );
        return;
      }
      await nav?.clipboard?.writeText( `${ text } ${ profile.shareUrl }` );
      this.scoreShareMessage = 'Link copied.';
    } catch {
      // The person closed the share sheet.
    }
  }

  private scoreCardFile ( profile: NonNullable<FindAwardsService['profile']> ): Promise<File | null> {
    if ( typeof document === 'undefined' ) return Promise.resolve( null );
    const canvas = document.createElement( 'canvas' );
    canvas.width = 1080;
    canvas.height = 1080;
    const ctx = canvas.getContext( '2d' );
    if ( !ctx ) return Promise.resolve( null );
    const background = ctx.createLinearGradient( 0, 0, 1080, 1080 );
    background.addColorStop( 0, '#0b0f14' );
    background.addColorStop( 1, '#14263f' );
    ctx.fillStyle = background;
    ctx.fillRect( 0, 0, 1080, 1080 );
    const font = ( weight: number, size: number ) => `${ weight } ${ size }px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    ctx.fillStyle = '#7fb3d8';
    ctx.font = font( 700, 44 );
    ctx.fillText( 'Find', 96, 150 );
    ctx.fillStyle = '#ffffff';
    ctx.font = font( 700, 96 );
    ctx.fillText( profile.nickname, 96, 430, 888 );
    ctx.fillStyle = '#a9e0ff';
    ctx.font = font( 700, 64 );
    ctx.fillText( `${ profile.rank.name } · ${ profile.score.toLocaleString( 'en-US' ) }`, 96, 530, 888 );
    ctx.fillStyle = '#c9d4de';
    ctx.font = font( 400, 44 );
    const topBadge = profile.badges.filter( badge => badge.state === 'earned' ).at( -1 );
    const details = [ profile.streak.count > 1 ? `${ profile.streak.count }-day streak` : '', profile.weekTop ? `Top ${ profile.weekTop }% this week` : '', topBadge?.title || '' ].filter( Boolean ).join( ' · ' );
    if ( details ) ctx.fillText( details, 96, 610, 888 );
    ctx.fillStyle = '#7f8b96';
    ctx.font = font( 400, 38 );
    ctx.fillText( 'See how you’d score · find.16ahead.com', 96, 960, 888 );
    return new Promise( ( resolve ) => canvas.toBlob( ( blob ) => resolve( blob ? new File( [ blob ], 'find-score.png', { type: 'image/png' } ) : null ), 'image/png' ) );
  }

  private showCrewInvite ( code: string | null ): void {
    if ( !code || !/^[0-9A-Za-z]{4,8}$/.test( code ) ) return;
    this.findExperienceService.previewCrew( code ).subscribe( {
      next: ( response ) => { this.crewInvite = response.crew; },
      error: () => { this.crewInvite = null; },
    } );
  }

  joinInvitedCrew (): void {
    const invite = this.crewInvite;
    if ( !invite ) return;
    this.findExperienceService.joinCrew( invite.code ).subscribe( {
      next: ( response ) => {
        this.crewInvite = null;
        this.crewInviteMessage = `You joined “${ response.crew.name }”.`;
        this.setView( 'awards' );
      },
      error: ( err ) => { this.crewInviteMessage = err?.error?.message || 'Couldn’t join that crew.'; },
    } );
  }

  /** Daily Find: run the player's search in Find, counted for today's question. */
  runDailySearch ( query: string ): void {
    this.query = query;
    this.onSubmit();
  }

  onDailyUnlock ( award: FindAward ): void {
    if ( !this.pendingAwardUnlock ) this.pendingAwardUnlock = award;
  }

  /** Credits whoever shared the link this visit came from, once per link per browser. */
  private creditShareOpen ( ref: string | null ): void {
    if ( !ref || !/^[0-9A-Za-z]{8}$/.test( ref ) ) return;
    const key = `find-ref-${ ref }`;
    if ( this.readFlag( key ) ) return;
    this.writeFlag( key, true );
    this.findExperienceService.shareOpened( ref ).subscribe( { error: () => { } } );
  }

  get awards (): FindAwardView[] {
    return this.awardsService.awards;
  }

  get awardsProgress (): FindAwardsProgress {
    return this.awardsService.progress;
  }

  dismissAwardUnlock (): void {
    this.pendingAwardUnlock = null;
  }

  get leadVaultSearchUrl (): string {
    const query = String( this.result?.query || this.query || '' ).trim();
    return `https://app.16ahead.com/lead-vault?query=${encodeURIComponent( query )}`;
  }

  get isDetailView (): boolean {
    return this.activeView === 'detail';
  }

  get showPillBar (): boolean {
    return !!this.result && this.isResultView && !this.showEntityCard;
  }

  get shelfTitle (): string {
    const base = String( this.result?.query || this.query || '' ).trim();
    const context = String( this.activeContext || '' ).trim();
    if ( base && context ) {
      return `${base} · ${context}`;
    }
    return base || 'Find';
  }

  get currentPills (): string[] {
    return this.currentCard?.pills?.slice( 0, 4 ) || [];
  }

  get currentAnswerText (): string {
    return String( this.currentCard?.answer || this.currentCard?.summary || '' ).trim();
  }

  get currentBusinessName (): string {
    return this.businessTitleParts.name || String( this.currentCard?.title || '' ).trim();
  }

  get currentBusinessAddress (): string {
    return String( this.currentCard?.address || '' ).trim() || this.businessTitleParts.address;
  }

  get currentBusinessPhone (): string {
    return String( this.currentCard?.phone || '' ).trim();
  }

  get currentBusinessPhoneHref (): string {
    return this.phoneHref( this.currentBusinessPhone );
  }

  phoneHref ( phone: string ): string {
    return `tel:${ phone.replace( /[^\d+]/g, '' ) }`;
  }

  /** A business with more than one verified location lists them all in its result. */
  get currentLocations (): FindBusinessLocation[] {
    const locations = this.currentCard?.locations || [];
    return locations.length > 1 ? locations : [];
  }

  /** A search that didn't send a position has no distances; "How far?" works them out on the device. */
  get canShowLocationDistances (): boolean {
    const locations = this.currentLocations;
    return locations.length > 0
      && !locations.some( location => location.distance )
      && locations.some( location => Number.isFinite( location.latitude ) && Number.isFinite( location.longitude ) );
  }

  /** The position stays in the browser: each location's distance, nearest first (like the backend's addLocationDistances). */
  async showLocationDistances (): Promise<void> {
    const card = this.currentCard;
    if ( !card?.locations?.length ) return;
    this.locationDistancesNote = '';
    this.locationDistancesLoading = true;
    const position = await this.requestPosition();
    this.locationDistancesLoading = false;
    if ( !position ) {
      this.locationDistancesNote = 'Location is blocked or unavailable. Allow it for this site in your browser settings, then try again.';
      return;
    }
    this.addLocationDistances( card, position );
  }

  private addLocationDistances ( card: FindRankedResult, position: { latitude: number; longitude: number } ): void {
    if ( !card.locations?.length ) return;
    card.locations = card.locations
      .map( location => Number.isFinite( location.latitude ) && Number.isFinite( location.longitude )
        ? { ...location, distance: `${ ( distanceMeters( position, location.latitude!, location.longitude! ) / 1609.34 ).toFixed( 1 ) } mi` }
        : location )
      .sort( ( a, b ) => parseFloat( a.distance || 'Infinity' ) - parseFloat( b.distance || 'Infinity' ) );
  }

  /**
   * Distances without a tap, when the browser already lets Find use the
   * location (or this session already has it). Never asks: someone who
   * hasn't allowed it still gets "How far?", and the browser's prompt
   * follows their tap.
   */
  private async fillLocationDistancesIfAllowed (): Promise<void> {
    const cards = this.allCards.filter( card => ( card.locations?.length || 0 ) > 1
      && !card.locations!.some( location => location.distance )
      && card.locations!.some( location => Number.isFinite( location.latitude ) && Number.isFinite( location.longitude ) ) );
    if ( !cards.length ) return;
    if ( !this.lastKnownPosition && !( await this.locationAlreadyAllowed() ) ) return;
    const position = await this.requestPosition();
    if ( !position ) return;
    cards.forEach( card => this.addLocationDistances( card, position ) );
  }

  private async locationAlreadyAllowed (): Promise<boolean> {
    try {
      if ( typeof navigator === 'undefined' || !navigator.permissions?.query ) return false;
      const status = await navigator.permissions.query( { name: 'geolocation' as PermissionName } );
      return status.state === 'granted';
    } catch {
      return false;
    }
  }

  /** "Bonhomie Coffee Bar (at Labour Temple)" reads as "Labour Temple" under the business name. */
  locationLabel ( location: FindBusinessLocation ): string {
    const at = location.name.match( /\((?:at\s+)?([^)]+)\)\s*$/i );
    if ( at ) return at[1].trim();
    if ( location.name && location.name !== this.currentBusinessName ) return location.name;
    return location.address.split( ',' )[0];
  }

  get currentBusinessMeta (): string[] {
    return this.businessTitleParts.meta;
  }

  private static readonly STREET_ADDRESS = /^\d{1,6}\s+[\w .'#-]*\b(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Way|Dr|Drive|Ln|Lane|Pl|Place|Hwy|Highway|Pkwy|Parkway|Ct|Court|Ter|Terrace|Cir|Circle|Sq|Square)\b\.?(?:\s+(?:N|S|E|W|NE|NW|SE|SW))?$/i;
  private static readonly CITY_STATE = /^[A-Za-z .'-]+, [A-Z]{2}(?: \d{5})?$/;

  private get businessTitleParts (): { name: string; address: string; meta: string[] } {
    const title = String( this.currentCard?.title || '' ).trim();
    const segments = title.split( /\s+-\s+/ ).map( segment => segment.trim() ).filter( Boolean );
    if ( segments.length < 2 ) return { name: title, address: '', meta: [] };

    // A street address segment: "123 Main St, Seattle, WA", or just
    // "9413 16th Ave SW" when the city comes in its own later segment
    // ("... - Seattle, WA - ..."), as on listing sites like EverOut.
    const addressIndex = segments.findIndex( segment =>
      /^\d{1,6}\s+[^-]+,/.test( segment ) || FindHomeComponent.STREET_ADDRESS.test( segment ) );
    if ( addressIndex < 1 ) return { name: title, address: '', meta: [] };

    let address = segments[addressIndex];
    if ( !address.includes( ',' ) ) {
      const city = segments.slice( addressIndex + 1 ).find( segment => FindHomeComponent.CITY_STATE.test( segment ) );
      if ( city ) address = `${ address }, ${ city }`;
    }

    const metadata = segments.slice( 1, addressIndex ).join( ' - ' );
    const meta = metadata.match( /Updated\s+[^&-]+|[\d,]+\s+Photos?|[\d,]+\s+Reviews?/gi ) || [];
    return {
      name: segments[0],
      address,
      meta: meta.map( item => item.trim() )
    };
  }

  get currentBusinessHours (): FindBusinessHours | null {
    const structured = this.currentCard?.hours;
    if ( structured?.days?.length ) return structured;
    return this.parseHoursFromText( this.currentAnswerText );
  }

  get currentHoursFromSummary (): boolean {
    return !this.currentCard?.hours && !!this.currentBusinessHours;
  }

  isTodayHoursDay ( day: string ): boolean {
    const today = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()];
    return String( day || '' ).toLowerCase() === today.toLowerCase() || String( day || '' ).toLowerCase() === today.slice( 0, 3 ).toLowerCase();
  }

  // Image rule (applies to every result type):
  //   the result's own image      -> hero spot
  //   Find's default artwork      -> small thumbnail, never the hero
  //   no image                    -> text takes the full width
  get imageState (): FindImageState {
    if ( this.currentOwnImage ) return 'own';
    if ( this.currentFallbackImage ) return 'fallback';
    return 'none';
  }

  /** The result's own image, when it has a usable one that isn't Find's default artwork. */
  get currentOwnImage (): string {
    if ( this.isWeatherMode || this.isConversionMode || this.isInstantMode ) return '';
    const image = this.currentRawImage;
    return this.isUsableImage( image ) && !this.isFindFallbackUrl( image ) ? image : '';
  }

  /** Find's own default artwork for this result. Only ever shown as a thumbnail. */
  get currentFallbackImage (): string {
    if ( this.isWeatherMode || this.isConversionMode || this.isInstantMode || this.currentOwnImage ) return '';
    const raw = this.currentRawImage;
    const fallback = this.isFindFallbackUrl( raw ) ? raw : this.defaultFallbackImage;
    return this.isUsableImage( fallback ) ? fallback : '';
  }

  private get currentRawImage (): string {
    if ( this.isMovieMode ) return String( this.movieRatings?.posterUrl || '' ).trim();
    if ( this.isGroundedAnswerSlide ) return String( this.result?.answer?.imageUrl || '' ).trim();
    return String( this.currentCard?.imageUrl || '' ).trim();
  }

  private get defaultFallbackImage (): string {
    if ( this.isHeadlineMode ) {
      return this.headlineKind === 'news' ? '/fallback/find-news.png' : '/fallback/find-sports.png';
    }
    const searchText = [
      this.result?.query,
      this.result?.normalizedQuery,
      this.result?.answer?.text,
      this.currentCard?.title
    ].join( ' ' ).toLowerCase();
    return /\b(sports?|nfl|nba|wnba|mlb|nhl|soccer|football|basketball|baseball|hockey)\b/.test( searchText )
      ? '/fallback/find-sports.png'
      : '';
  }

  // Our own /fallback/ artwork, whether the frontend picked it or the
  // backend returned it as the result image.
  private isFindFallbackUrl ( image: string ): boolean {
    if ( !image ) return false;
    try {
      const url = new URL( image, typeof window === 'undefined' ? 'https://find.16ahead.com' : window.location.origin );
      const sameOrigin = typeof window !== 'undefined' && url.origin === window.location.origin;
      return url.pathname.startsWith( '/fallback/' ) && ( sameOrigin || [ 'find.taliferro.tech', 'find.16ahead.com' ].includes( url.hostname ) );
    } catch {
      return false;
    }
  }

  // --- News / Sports headlines (hourly RSS snapshot) ---

  get isHeadlineMode (): boolean {
    const type = this.result?.queryType;
    return !!this.result?.rssBacked || type === 'sports' || type === 'news';
  }

  get headlineKind (): 'sports' | 'news' {
    return this.result?.queryType === 'news' ? 'news' : 'sports';
  }

  get currentHeadlineSource (): string {
    return String( this.currentCard?.rssSource || this.currentCard?.displayUrl || '' ).trim();
  }

  /** "From CBS Sports, BBC Sport and Sky Sports · updated hourly" */
  get headlineAttribution (): string {
    const sources = Array.from( new Set(
      this.allResults.map( card => String( card.rssSource || '' ).trim() ).filter( Boolean )
    ) );
    if ( !sources.length ) return 'Updated hourly';
    const list = sources.length === 1
      ? sources[0]
      : `${ sources.slice( 0, -1 ).join( ', ' ) } and ${ sources[sources.length - 1] }`;
    return `From ${ list } · updated hourly`;
  }

  /** "just now", "12m ago", "4h ago", "Yesterday", then a short date. */
  relativeTime ( value: string | null | undefined ): string {
    const time = new Date( String( value || '' ) ).getTime();
    if ( !Number.isFinite( time ) ) return '';
    const minutes = Math.floor( ( Date.now() - time ) / 60000 );
    if ( minutes < 1 ) return 'just now';
    if ( minutes < 60 ) return `${ minutes }m ago`;
    const hours = Math.floor( minutes / 60 );
    if ( hours < 24 ) return `${ hours }h ago`;
    const yesterday = new Date();
    yesterday.setDate( yesterday.getDate() - 1 );
    if ( new Date( time ).toDateString() === yesterday.toDateString() ) return 'Yesterday';
    return new Date( time ).toLocaleDateString( undefined, { month: 'short', day: 'numeric' } );
  }

  // --- Pager ---

  /** Weather, conversion and movie answers are a single result: Back only, no segments. */
  get isSingleResultMode (): boolean {
    return this.isWeatherMode || this.isConversionMode || this.isMovieMode || this.isInstantMode;
  }

  get pagerCenterLabel (): string {
    if ( this.isWeatherMode ) return 'Weather';
    if ( this.isInstantMode ) return this.instant?.label || 'Result';
    if ( this.isConversionMode ) return this.conversionCategory === 'currency' ? 'Currency conversion' : 'Unit conversion';
    if ( this.isMovieMode ) return 'Movie';
    return '';
  }

  get pagerPrevious (): FindPagerTarget {
    if ( this.isDetailView ) return { label: 'Back', title: 'All results' };
    if ( this.viewingGroundedAnswer || this.isSingleResultMode ) return { label: 'Back', title: 'New search' };
    if ( this.resultIndex === 0 ) {
      return this.isQuestionMode && this.questionAnswerText
        ? { label: 'Previous', title: 'Results' }
        : { label: 'Back', title: 'New search' };
    }
    return this.pagerTarget( 'Previous', this.allCards[this.resultIndex - 1] );
  }

  get pagerNext (): FindPagerTarget | null {
    if ( this.isDetailView || this.isSingleResultMode ) return null;
    const card = this.viewingGroundedAnswer ? this.allCards[0] : this.allCards[this.resultIndex + 1];
    return card ? this.pagerTarget( 'Next', card ) : null;
  }

  /** Card shown after the current one, for the phone-only "Next" preview under a headline. */
  get nextHeadlineCard (): FindRankedResult | null {
    if ( !this.isHeadlineMode ) return null;
    return this.allCards[this.resultIndex + 1] ?? null;
  }

  get pagerSegments (): Array<{ current: boolean; color: string }> {
    const current = this.viewingGroundedAnswer ? -1 : this.resultIndex;
    return this.allCards.map( ( _, index ) => ( {
      current: index === current,
      color: index <= current ? this.logoColors[index % this.logoColors.length] : 'var(--surface2)'
    } ) );
  }

  private pagerTarget ( label: string, card: FindRankedResult ): FindPagerTarget {
    const details = this.isHeadlineMode
      ? [ String( card.rssSource || '' ).trim(), this.relativeTime( card.publishedAt ) ].filter( Boolean )
      : [];
    return { label: [ label, ...details ].join( ' · ' ), title: String( card.title || '' ).trim() };
  }

  // --- Actions ---

  get currentActions (): FindAction[] {
    if ( this.isInstantMode && this.instant ) {
      const text = `${ this.instant.title }: ${ this.instant.value }`;
      return [ { key: 'copy-result', label: 'Copy result', shortLabel: 'Copy', icon: 'fa-copy', copyText: text } ];
    }
    if ( this.isConversionMode ) {
      const text = this.conversionResultText;
      return text ? [ { key: 'copy-result', label: 'Copy result', shortLabel: 'Copy', icon: 'fa-copy', copyText: text } ] : [];
    }
    if ( this.isHeadlineMode ) {
      const url = String( this.currentCard?.url || '' ).trim();
      if ( !url ) return [];
      const source = this.currentHeadlineSource;
      return [
        { key: 'read', label: source ? `Read on ${ source }` : 'Read article', shortLabel: 'Read', icon: 'fa-arrow-up-right-from-square', href: url },
        { key: 'copy-link', label: 'Copy link', shortLabel: 'Copy', icon: 'fa-copy', copyText: url },
        this.saveToKnowledgeAction,
      ];
    }
    if ( this.isQuestionMode || this.isMovieMode || this.isWeatherMode || !this.currentCard ) return [];

    // Any result with a link gets Visit site + Copy link; a place (hours,
    // address, phone, or a local search) also gets Directions first, plus
    // Call when there's a phone number - Go · Call · Site · Copy.
    const actions: FindAction[] = [];
    // A guide shop in a nearby list: its store page in Find comes first, and
    // there's no Directions (we only know its city, not its address).
    const guideQuery = this.currentCard.isGuideShop ? String( this.currentCard.findQuery || '' ).trim() : '';
    if ( guideQuery ) {
      actions.push( { key: 'store-page', label: 'Store page', shortLabel: 'Store', icon: 'fa-store', searchQuery: guideQuery } );
    }
    const mapsUrl = this.isPlaceResult && !guideQuery ? this.directionsUrl : '';
    if ( mapsUrl ) {
      actions.push( { key: 'maps', label: this.currentBusinessAddress ? 'Directions' : 'Open in Maps', shortLabel: 'Go', icon: 'fa-location-arrow', href: mapsUrl } );
    }
    if ( this.currentBusinessPhone ) {
      actions.push( { key: 'call', label: 'Call', shortLabel: 'Call', icon: 'fa-phone', href: this.currentBusinessPhoneHref } );
    }
    const url = String( this.currentCard.url || '' ).trim();
    if ( /^https?:\/\//i.test( url ) ) {
      actions.push( { key: 'site', label: 'Visit site', shortLabel: 'Site', icon: 'fa-globe', href: url } );
      actions.push( { key: 'copy-link', label: 'Copy link', shortLabel: 'Copy', icon: 'fa-copy', copyText: url } );
    }
    actions.push( this.saveToKnowledgeAction );
    return actions;
  }

  /**
   * "Save to Knowledge": opens Docs' /knowledge/save with this result filled
   * in (web-products/docs find-save.component.ts). Docs signs the person in
   * if needed and saves it to their Knowledge, free; editing it needs Docs.
   * Find itself stays account-free.
   */
  private get saveToKnowledgeAction (): FindAction {
    const card = this.currentCard;
    const answer = String( this.currentAnswerText || card?.answer || card?.summary || '' )
      .replace( /<[^>]+>/g, ' ' ).replace( /\s+/g, ' ' ).trim().slice( 0, 1500 );
    const query = String( this.result?.query || this.query || '' ).trim();
    // Refinements and pills, minus the search itself (that's the question)
    // and distance/rating pills.
    const keywords = [ ...new Set( [ ...this.breadcrumb, ...this.currentPills ] ) ]
      .filter( word => word && word.toLowerCase() !== query.toLowerCase() && !/^\d+(\.\d+)?\s*mi$|^★/.test( word ) )
      .slice( 0, 8 );
    const params = new URLSearchParams( {
      q: query,
      title: this.currentBusinessName || String( card?.title || '' ),
      answer,
      url: String( card?.url || '' ).trim(),
      keywords: keywords.join( ',' ),
    } );
    return {
      key: 'knowledge', label: 'Save to Knowledge', shortLabel: 'Save', icon: 'fa-book-bookmark',
      href: `https://docs.16ahead.com/knowledge/save?${ params.toString() }`,
    };
  }

  private get isPlaceResult (): boolean {
    return this.isLocalMode || !!this.currentBusinessHours || !!this.currentBusinessAddress || !!this.currentBusinessPhone;
  }

  /** Apple Maps on Apple devices, Google Maps elsewhere: directions to the
   *  address, or a search for the place name plus any "City, ST" in the title. */
  private get directionsUrl (): string {
    const address = this.currentBusinessAddress;
    const query = address || this.mapsSearchQuery;
    if ( !query ) return '';
    const encoded = encodeURIComponent( query );
    const isApple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test( navigator.userAgent );
    if ( isApple ) return address ? `https://maps.apple.com/?daddr=${ encoded }` : `https://maps.apple.com/?q=${ encoded }`;
    return address
      ? `https://www.google.com/maps/dir/?api=1&destination=${ encoded }`
      : `https://www.google.com/maps/search/?api=1&query=${ encoded }`;
  }

  /** "Young's Restaurant | Seattle, WA | View and Order Online" -> "Young's Restaurant Seattle, WA". */
  private get mapsSearchQuery (): string {
    const segments = String( this.currentCard?.title || '' )
      .split( /\s*[|–—]\s*|\s+-\s+/ )
      .map( segment => segment.trim() )
      .filter( Boolean );
    if ( !segments.length ) return '';
    const city = segments.slice( 1 ).find( segment => /^[A-Za-z .'-]+, [A-Z]{2}$/.test( segment ) );
    return [ segments[0], city ].filter( Boolean ).join( ' ' );
  }

  trackAction ( _: number, action: FindAction ): string {
    return action.key;
  }

  // pagerSegments builds new objects on every check; by position they stay put.
  trackByIndex ( index: number ): number {
    return index;
  }

  async copyAction ( action: FindAction ): Promise<void> {
    if ( !action.copyText ) return;
    try {
      await navigator.clipboard.writeText( action.copyText );
    } catch {
      return;
    }
    this.copiedActionKey = action.key;
    if ( this.copiedTimer !== null ) clearTimeout( this.copiedTimer );
    this.copiedTimer = setTimeout( () => {
      this.copiedActionKey = '';
      this.copiedTimer = null;
    }, 1500 );
  }

  // --- Compact feedback row ---

  feedbackPoints = 0;

  get feedbackSent (): boolean {
    return !!this.feedbackSentFor && this.feedbackSentFor === this.feedbackKey;
  }

  // After a rating, an optional comment ("Anything missing?"), as the
  // feedback widget asked before the result-page redesign. The rating goes on
  // the tap (points don't wait for typing); the comment is added to it.
  feedbackId = '';
  feedbackComment = '';
  feedbackCommentDone = false;

  sendFeedback ( rating: FindFeedbackRating ): void {
    if ( this.feedbackSent ) return;
    this.feedbackSentFor = this.feedbackKey;
    this.feedbackId = '';
    this.feedbackComment = '';
    this.feedbackCommentDone = false;
    this.findExperienceService.submitFeedback( {
      rating,
      query: String( this.result?.query || this.query || '' ).trim() || null,
      queryType: this.result?.queryType || null,
    } ).subscribe( {
      next: ( response ) => {
        this.feedbackId = response?.id || '';
        // Nowhere to attach a comment: just say thanks.
        if ( !this.feedbackId ) this.feedbackCommentDone = true;
        this.feedbackPoints = response?.score?.points || 0;
        const unlock = this.awardsService.applyAward( response?.score );
        if ( unlock && !this.pendingAwardUnlock ) this.pendingAwardUnlock = unlock;
      },
      error: () => { this.feedbackCommentDone = true; },
    } );
  }

  sendFeedbackComment (): void {
    const comment = this.feedbackComment.trim();
    this.feedbackCommentDone = true;
    if ( !comment || !this.feedbackId ) return;
    this.findExperienceService.addFeedbackComment( this.feedbackId, comment ).subscribe( { error: () => { } } );
  }

  private get feedbackKey (): string {
    return String( this.result?.query || this.query || '' ).trim().toLowerCase();
  }

  // --- Weather ---

  /** Font Awesome icon plus a colour tone (sun / cloud / rain / snow) for a condition. */
  weatherIcon ( condition: string | null | undefined ): { icon: string; tone: string } {
    const text = String( condition || '' ).toLowerCase();
    if ( /thunder|storm/.test( text ) ) return { icon: 'fa-cloud-bolt', tone: 'rain' };
    if ( /snow|sleet|flurr|ice|blizzard/.test( text ) ) return { icon: 'fa-snowflake', tone: 'snow' };
    if ( /rain|shower|drizzle/.test( text ) ) return { icon: 'fa-cloud-rain', tone: 'rain' };
    if ( /fog|haze|smoke|mist/.test( text ) ) return { icon: 'fa-smog', tone: 'cloud' };
    if ( /partly|mostly sunny|mostly clear/.test( text ) ) return { icon: 'fa-cloud-sun', tone: 'sun' };
    if ( /sun|clear|fair/.test( text ) ) return { icon: 'fa-sun', tone: 'sun' };
    return { icon: 'fa-cloud', tone: 'cloud' };
  }

  /** "Saturday" -> "Sat", so day names fit the narrow forecast column. */
  forecastDayLabel ( day: FindWeatherForecastDay ): string {
    return String( day.label || day.date || '' ).replace( /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*day\b/g, '$1' );
  }

  /** Position of a day's low→high bar within the whole forecast's range, in %. */
  forecastBar ( day: FindWeatherForecastDay ): { left: number; width: number } | null {
    const forecast = this.result?.weather?.forecast || [];
    const temps = forecast
      .flatMap( item => [ item.lowF, item.highF ] )
      .filter( ( value ): value is number => typeof value === 'number' && Number.isFinite( value ) );
    if ( !temps.length || typeof day.lowF !== 'number' || typeof day.highF !== 'number' ) return null;
    const min = Math.min( ...temps );
    const range = Math.max( ...temps ) - min;
    if ( range <= 0 ) return { left: 0, width: 100 };
    return {
      left: ( day.lowF - min ) / range * 100,
      width: Math.max( 4, ( day.highF - day.lowF ) / range * 100 )
    };
  }

  isImageBroken ( url: string | null | undefined ): boolean {
    const normalized = String( url || '' ).trim();
    return !normalized || this.brokenImageUrls.has( normalized );
  }

  onImageError ( url: string | null | undefined ): void {
    const normalized = String( url || '' ).trim();
    if ( normalized ) this.brokenImageUrls.add( normalized );
  }

  /**
   * Some image servers answer a blocked request with a 1x1 placeholder instead
   * of an error, which left an empty grey box. Treat those as broken too.
   */
  onImageLoad ( event: Event, url: string | null | undefined ): void {
    const image = event.target as HTMLImageElement | null;
    if ( image && image.naturalWidth > 0 && image.naturalWidth <= 2 && image.naturalHeight <= 2 ) this.onImageError( url );
  }

  /**
   * The big photo slot needs a photo. A logo-sized picture (eastseattlepartners.com's
   * 237x48 white logo, 2026-12-02) stretched into it is a blur, so it's dropped
   * and the result shows the thumbnail or text-only layout instead.
   */
  onHeroLoad ( event: Event, url: string | null | undefined ): void {
    const image = event.target as HTMLImageElement | null;
    const width = image?.naturalWidth || 0;
    const height = image?.naturalHeight || 0;
    if ( width > 0 && ( width < 320 || height < 160 || width / Math.max( height, 1 ) > 4 ) ) this.onImageError( url );
    else this.onImageLoad( event, url );
  }

  /** What a running search is doing, from the backend's own progress messages. */
  get searchStageText (): string {
    if ( this.searchStage === 'checking' && this.checkingPageCount > 0 ) {
      return `Checking ${ this.checkingPageCount } ${ this.checkingPageCount === 1 ? 'page' : 'pages' }…`;
    }
    return this.searchStage === 'checking' ? 'Checking the results…' : 'Understanding your search…';
  }

  get liveElapsedSeconds (): string {
    return ( this.loadingElapsedMs / 1000 ).toFixed( 1 );
  }

  get responseSeconds (): string {
    return ( this.lastResponseMs / 1000 ).toFixed( 1 );
  }

  get questionAnswerText (): string {
    return String( this.result?.answer?.text || '' ).trim();
  }

  get questionReferences () {
    return this.result?.answer?.references || [];
  }

  /**
   * The Images row under the result (a user asked for image search,
   * 2026-11-27). Pictures come from the search's own sources, which already
   * carry their page's image, so this costs no extra request. An answer's
   * references come first (their cards stay text-only), then the rest of the
   * sources in rank order: a "top pick" result has no references at all.
   * Leaves out the hero picture, Find's own artwork (default art and branded
   * source cards) and broken images. Not shown for cards, places, news,
   * weather, conversions or instant answers.
   */
  answerImages: FindAnswerImage[] = [];
  private answerImagesKey = '';
  private answerImagesSource: FindRankedResult[] | null = null;

  /**
   * Keeps answerImages a plain property for the template. A getter there ran
   * on every change check and returned a new array each time, so *ngFor
   * rebuilt the tiles, their images reloaded, and each load ran another
   * check (the page slowed down, 2026-11-28). This rebuilds the list only
   * when something it depends on changes.
   */
  ngDoCheck (): void {
    const key = [ this.activeView, this.resultIndex, this.viewingGroundedAnswer, !!this.entity, this.entityDismissed, this.brokenImageUrls.size, this.result?.queryType, this.result?.rssBacked, this.result?.answer?.imageUrl ].join( '|' );
    if ( key === this.answerImagesKey && this.allResults === this.answerImagesSource ) return;
    this.answerImagesKey = key;
    this.answerImagesSource = this.allResults;
    this.answerImages = this.buildAnswerImages();
  }

  trackAnswerImage ( _index: number, picture: FindAnswerImage ): string {
    return picture.image;
  }

  private buildAnswerImages (): FindAnswerImage[] {
    if ( this.activeView !== 'result' || this.showEntityCard || this.isSingleResultMode || this.isLocalMode || this.isHeadlineMode ) return [];
    const normalize = ( url: string ) => String( url || '' ).trim().replace( /\/+$/, '' );
    const byUrl = new Map<string, FindRankedResult>();
    for ( const item of this.allResults ) {
      if ( item?.url ) byUrl.set( normalize( item.url ), item );
    }
    const referenceItems = this.isGroundedAnswerSlide ?
      this.questionReferences.map( ref => byUrl.get( normalize( ref.url ) ) ).filter( ( item ): item is FindRankedResult => !!item ) :
      [];
    const seen = new Set<string>( [ this.currentOwnImage ].filter( Boolean ) );
    const images: FindAnswerImage[] = [];
    for ( const item of [ ...referenceItems, ...this.allResults ] ) {
      if ( images.length >= FindHomeComponent.MAX_ANSWER_IMAGES ) break;
      const image = String( item.imageUrl || '' ).trim();
      if ( !this.isUsableImage( image ) || this.isFindFallbackUrl( image ) || seen.has( image ) ) continue;
      seen.add( image );
      images.push( { url: item.url, image, site: item.displayUrl || '', title: item.title || '' } );
    }
    return images;
  }

  private static readonly MAX_ANSWER_IMAGES = 8;

  /**
   * The Images row stays closed until the user taps "Show images", so no
   * picture is downloaded unless asked for (Ty, 2026-11-28: don't slow the
   * page down). Each new search starts closed again.
   */
  answerImagesShown = false;

  showAnswerImages (): void {
    this.answerImagesShown = true;
  }

  get isGroundedAnswerSlide (): boolean {
    // The generated answer leads as its own slide (see viewingGroundedAnswer)
    // rather than replacing the top-ranked source card — swiping forward
    // reaches every ranked result exactly as before.
    return this.isQuestionMode && this.viewingGroundedAnswer && !!this.questionAnswerText;
  }

  get currentQuestionEyebrow (): string {
    return this.isGroundedAnswerSlide ? 'Results' : `Result ${this.resultIndex + 1}`;
  }

  get currentQuestionTitle (): string {
    if ( this.isGroundedAnswerSlide ) {
      return String( this.result?.query || '' ).trim();
    }
    return String( this.currentCard?.title || this.result?.query || '' ).trim();
  }

  get currentQuestionText (): string {
    return this.isGroundedAnswerSlide ? this.questionAnswerText : this.currentAnswerText;
  }

  onConversionAmountChange ( value: number | string ): void {
    this.conversionAmountText = String( value ?? '' ).replace( /[^\d.-]/g, '' );
    const next = Number( this.conversionAmountText );
    this.conversionAmount = Number.isFinite( next ) ? next : 0;
    this.calculateConversion();
  }

  appendConversionDigit ( digit: string ): void {
    const current = this.conversionAmountText === '0' ? '' : this.conversionAmountText;
    this.onConversionAmountChange( `${current}${digit}` );
  }

  appendConversionDecimal (): void {
    if ( this.conversionAmountText.includes( '.' ) ) return;
    this.conversionAmountText = `${this.conversionAmountText || '0'}.`;
    this.conversionAmount = Number( this.conversionAmountText ) || 0;
    this.calculateConversion();
  }

  deleteConversionDigit (): void {
    const next = this.conversionAmountText.slice( 0, -1 );
    this.onConversionAmountChange( next || '0' );
  }

  clearConversionAmount (): void {
    this.onConversionAmountChange( '0' );
  }

  onConversionUnitChange (): void {
    this.refreshCurrencyRate();
    this.calculateConversion();
  }

  swapConversion (): void {
    const previousInput = this.conversionInputUnit;
    this.conversionInputUnit = this.conversionOutputUnit;
    this.conversionOutputUnit = previousInput;
    this.refreshCurrencyRate();
    this.calculateConversion();
  }

  /** Backspace key: tap deletes one digit, a long press clears the amount. */
  onBackspacePointerDown (): void {
    this.cancelBackspacePress();
    this.backspaceLongPressed = false;
    this.backspaceTimer = setTimeout( () => {
      this.backspaceLongPressed = true;
      this.backspaceTimer = null;
      this.clearConversionAmount();
    }, 500 );
  }

  cancelBackspacePress (): void {
    if ( this.backspaceTimer !== null ) {
      clearTimeout( this.backspaceTimer );
      this.backspaceTimer = null;
    }
  }

  onBackspaceClick (): void {
    this.cancelBackspacePress();
    if ( this.backspaceLongPressed ) {
      this.backspaceLongPressed = false;
      return;
    }
    this.deleteConversionDigit();
  }

  /** Short unit shown in the unit pill: "USD", "°F", "km". */
  conversionUnitShort ( unit: string ): string {
    if ( this.conversionCategory === 'temperature' ) return unit === 'K' ? 'K' : `°${ unit }`;
    return this.unitShortNames[unit] || unit;
  }

  private readonly unitShortNames: Record<string, string> = {
    l: 'L', floz: 'fl oz', kph: 'km/h', mps: 'm/s', knot: 'kn', sqin: 'sq in', sqft: 'sq ft',
    sqm: 'm²', sqkm: 'km²', sqmi: 'sq mi', acre: 'ac', tonne: 't', cup: 'cup',
  };

  /** Full unit name shown under the amount: "US Dollar", "Kilometers". */
  conversionUnitName ( unit: string ): string {
    const option = this.conversionUnitOptions.find( item => item.value === unit );
    return String( option?.label || unit ).replace( /\s*\([^)]*\)\s*$/, '' );
  }

  get conversionResultText (): string {
    if ( this.conversionOutputAmount === null ) return '';
    const output = Number( this.conversionOutputAmount.toFixed( 4 ) );
    return `${ this.conversionAmount } ${ this.conversionUnitShort( this.conversionInputUnit ) } = ${ output } ${ this.conversionUnitShort( this.conversionOutputUnit ) }`;
  }

  get currentQuestionSourceUrl (): string {
    if ( this.isGroundedAnswerSlide ) return '';
    return String( this.currentCard?.displayUrl || '' ).trim();
  }

  // Surfaces the backend's sourceType classification as a trust badge so a
  // verified .gov/.edu/medical result doesn't look indistinguishable from an
  // ordinary publisher link — users otherwise have no way to tell a
  // legitimate government site apart from a lookalike before clicking.
  private readonly sourceTrustLabels: Partial<Record<FindSourceType, string>> = {
    government: 'Verified government site',
    official: 'Verified official site',
    medical: 'Verified medical source',
    academic: 'Verified academic source',
    encyclopedia: 'Encyclopedia',
  };

  sourceTrustLabel ( sourceType: FindSourceType | undefined | null ): string {
    return sourceType ? ( this.sourceTrustLabels[sourceType] || '' ) : '';
  }

  formatRichText ( text: string ): string {
    const normalized = String( text || '' )
      .replace( /\r\n/g, '\n' )
      .replace( /\n{3,}/g, '\n\n' )
      .trim();

    if ( !normalized ) return '';

    return this.normalizeParagraphs( normalized )
      .map( paragraph => this.renderRichTextBlock( paragraph ) )
      .join( '' );
  }

  private updateCards (): void {
    this.viewingGroundedAnswer = this.result?.queryType === 'question' && !!this.result?.answer?.text;
    if ( !this.result || !Array.isArray( this.result.results ) ) {
      this.allResults = [];
      this.allCards = [];
      this.gridVisibleCount = 10;
      this.currentCard = null;
      return;
    }
    this.allResults = this.result.results
      .slice( 0, 16 )
      .map( ( item, index ) => ( {
        ...item,
        rank: index + 1,
        imageUrl: this.isRealImage( item.imageUrl ) ? item.imageUrl : ''
      } ) )
      .filter( card => !!card.imageUrl || !!String( card.summary || '' ).trim() );
    this.allCards = this.allResults.slice( 0, 10 );
    this.gridVisibleCount = Math.min( 10, this.allResults.length );
    if ( this.selectedResultIndex >= this.allCards.length ) {
      this.selectedResultIndex = 0;
    }
    if ( this.resultIndex >= this.allCards.length ) {
      this.resultIndex = 0;
    }
    this.currentCard = this.allCards[this.resultIndex] ?? null;
  }

  /** A local result's distance ("0.5 mi"), which the backend sends as a pill. */
  cardDistance ( card: FindRankedResult ): string {
    return card.pills?.find( pill => /^\d+(?:\.\d+)?\s*mi$/.test( pill ) ) || '';
  }

  get gridCards (): FindRankedResult[] {
    return this.allResults.slice( 0, this.gridVisibleCount );
  }

  get hasMoreGridResults (): boolean {
    return this.gridVisibleCount < this.allResults.length;
  }

  get totalResultCount (): number {
    return this.allResults.length;
  }

  loadMoreGridResults (): void {
    this.gridVisibleCount = Math.min( this.allResults.length, this.gridVisibleCount + 10 );
  }

  private isRealImage ( url: string ): boolean {
    return !!url && !url.startsWith( 'data:image/svg+xml' );
  }

  private isUsableImage ( url: string | null | undefined ): boolean {
    const normalized = String( url || '' ).trim();
    return !!normalized && !this.brokenImageUrls.has( normalized );
  }

  private normalizeParagraphs ( text: string ): string[] {
    const explicitParagraphs = text.split( /\n{2,}/ ).map( paragraph => paragraph.trim() ).filter( Boolean );
    if ( explicitParagraphs.length !== 1 || explicitParagraphs[0].includes( '\n' ) ) {
      return explicitParagraphs;
    }

    const singleParagraph = explicitParagraphs[0];
    // A sentence ends at punctuation followed by a space, so the dots inside
    // a web address like "https://aetherapparel.com/" don't split it.
    const sentences = singleParagraph.split( /(?<=[.!?])\s+/ )
      .map( sentence => sentence.trim() )
      .filter( Boolean );

    if ( singleParagraph.length < 240 || sentences.length < 4 ) {
      return explicitParagraphs;
    }

    const chunkSize = sentences.length >= 6 ? 2 : 3;
    const regrouped: string[] = [];
    for ( let index = 0; index < sentences.length; index += chunkSize ) {
      regrouped.push( sentences.slice( index, index + chunkSize ).join( ' ' ) );
    }
    return regrouped;
  }

  private renderRichTextBlock ( block: string ): string {
    const lines = block.split( '\n' ).map( line => line.trim() ).filter( Boolean );
    if ( lines.length === 0 ) return '';

    const bulletLines = lines.filter( line => /^([-*•]|\d+[.)])\s+/.test( line ) );
    if ( bulletLines.length === lines.length ) {
      const ordered = lines.every( line => /^\d+[.)]\s+/.test( line ) );
      const tag = ordered ? 'ol' : 'ul';
      const items = lines
        .map( line => line.replace( /^([-*•]|\d+[.)])\s+/, '' ) )
        .map( line => `<li>${ this.escapeHtml( line ) }</li>` )
        .join( '' );
      return `<${ tag }>${ items }</${ tag }>`;
    }

    return `<p>${ lines.map( line => this.escapeHtml( line ) ).join( '<br>' ) }</p>`;
  }

  private escapeHtml ( text: string ): string {
    return String( text || '' )
      .replace( /&/g, '&amp;' )
      .replace( /</g, '&lt;' )
      .replace( />/g, '&gt;' );
  }

  private parseHoursFromText ( text: string ): FindBusinessHours | null {
    const source = String( text || '' ).replace( /\u2013|\u2014/g, '-' );
    if ( !/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:day)?\b/i.test( source ) ) return null;

    const dayPattern = '\\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\\b';
    const matches = Array.from( source.matchAll( new RegExp( `${ dayPattern }\\s*[-:]`, 'gi' ) ) );
    if ( !matches.length ) return null;

    const days: FindBusinessHoursDay[] = matches.map( ( match, index ) => {
      const start = ( match.index || 0 ) + match[0].length;
      const end = index + 1 < matches.length ? ( matches[index + 1].index || source.length ) : source.length;
      const segment = source.slice( start, end ).replace( /[.,…]+\s*$/, '' );
      if ( /\bclosed\b/i.test( segment ) ) {
        return { day: this.normalizeDayName( match[1] ), periods: [], isClosed: true };
      }
      if ( /24\s*hours|open\s*24/i.test( segment ) ) {
        return { day: this.normalizeDayName( match[1] ), periods: [], isTwentyFourHours: true };
      }
      const periods = Array.from( segment.matchAll( /(\d{1,2}(?::\d{2})?\s*(?:AM|PM))\s*-\s*(\d{1,2}(?::\d{2})?\s*(?:AM|PM))/gi ) )
        .map( period => ( { open: period[1].replace( /\s+/g, ' ' ), close: period[2].replace( /\s+/g, ' ' ) } ) );
      return { day: this.normalizeDayName( match[1] ), periods };
    } ).filter( day => day.isClosed || day.isTwentyFourHours || day.periods.length > 0 );

    if ( !days.length ) return null;
    return { days, isOpenNow: undefined };
  }

  private normalizeDayName ( value: string ): string {
    const names: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
    const normalized = String( value || '' ).toLowerCase();
    return names[normalized.slice( 0, 3 )] || value;
  }

  // Places results fall back to a Google Maps link (googleMapsUri, or a
  // constructed place-id URL) when a business has no real website — nothing
  // useful to scrape/summarize there, unlike an actual business site.
  private isGoogleMapsUrl ( url: string | null | undefined ): boolean {
    try {
      const parsed = new URL( String( url || '' ) );
      const host = parsed.hostname.replace( /^www\./, '' );
      return host === 'maps.google.com' || ( host === 'google.com' && parsed.pathname.startsWith( '/maps' ) );
    } catch {
      return false;
    }
  }

  private loadSummary (): void {
    this.summarySub?.unsubscribe();
    const card = this.allCards[0];
    // First-party cards already carry curated, approved copy (see
    // findFirstPartyCatalog.js) — an LLM rewrite of it risks mangling
    // brand names and drifting from approved wording.
    if ( !card || card.isFirstParty ) return;
    this.summarySub = this.findExperienceService.summarize( {
      // A nearby business is described as itself: asked with the search
      // ("where can i find dress shoes"), the summary answered the question
      // in general instead of saying what this store is.
      query: this.isLocalMode ? card.title : this.query,
      url: card.url,
      title: card.title,
    } ).subscribe( {
      next: ( res ) => {
        if ( ( res?.answer || res?.hours ) && this.allCards[0]?.url === card.url ) {
          // Enhance, never replace: the summary goes in its own box, and its
          // scraped hours only fill a gap. Google Places hours are a full
          // week; the summary's are often one day off the business's site.
          const top = this.allCards[0];
          const summary = String( res.answer || '' ).trim();
          const ownText = String( top.answer || top.summary || '' ).trim();
          const patch = {
            ...( summary && summary !== ownText ? { aiSummary: summary } : {} ),
            ...( res.hours?.days?.length && !top.hours?.days?.length ? { hours: res.hours } : {} )
          };
          if ( !Object.keys( patch ).length ) return;
          this.allCards[0] = { ...this.allCards[0], ...patch };
          if ( this.resultIndex === 0 ) this.currentCard = this.allCards[0];
          // allResults[0] only shares allCards[0]'s object reference until
          // this reassignment — patch it too so the grid view's tile for
          // this same result doesn't show stale summary/hours data.
          if ( this.allResults[0]?.url === card.url ) {
            this.allResults[0] = { ...this.allResults[0], ...patch };
          }
        }
      },
      error: () => {},
    } );
  }

  highlightTerms ( text: string ): string {
    const safe = String( text || '' )
      .replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ).replace( />/g, '&gt;' );
    const query = String( this.result?.query || this.query || '' ).trim();
    if ( !query ) return safe;
    const words = query.split( /\s+/ ).filter( w => w.length > 2 );
    if ( !words.length ) return safe;
    // Whole words only, so "RunningShoeGeeks" isn't partly lit. A trailing
    // "s"/"es" is optional either way: "shoes" also lights "shoe".
    const stems = words.map( w => w.replace( /s$/i, '' ) );
    const escaped = stems.map( w => w.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' ) );
    const pattern = new RegExp( `\\b((?:${ escaped.join( '|' ) })(?:e?s)?)\\b`, 'gi' );
    return safe.replace( pattern, '<span class="find-highlight">$1</span>' );
  }

  /** Grid ranks read "01", "02"… (4b/4c/4d). */
  twoDigitRank ( index: number ): string {
    return String( index + 1 ).padStart( 2, '0' );
  }

  private readonly sourceTints = [ 'blue', 'cyan', 'pink', 'violet', 'yellow', 'green' ] as const;

  /** Hash the domain into one of the six tints, so a site always gets the same plate colour. */
  sourceTint ( domain: string | null | undefined ): string {
    const key = String( domain || '' ).toLowerCase();
    let hash = 0;
    for ( let i = 0; i < key.length; i++ ) hash = ( hash * 31 + key.charCodeAt( i ) ) >>> 0;
    return this.sourceTints[hash % this.sourceTints.length];
  }

  private readonly sourceKinds: Partial<Record<FindSourceType, string>> = {
    encyclopedia: 'Encyclopedia',
    medical: 'Health',
    government: 'Government',
    academic: 'Academic',
    official: 'Official site',
  };

  /** Kind label on a source plate. Publisher results have none, so the plate shows just the domain. */
  sourceKind ( card: FindRankedResult ): string {
    if ( card.address || card.phone ) return 'Local business';
    return this.sourceKinds[card.sourceType] || '';
  }

  /** Pill text, prefixed with its tilt direction (L/R/U/D) while tilt navigation is on. */
  pillLabel ( pill: string, index: number ): string {
    if ( !this.gyroEnabled ) return pill;
    const letter = ( Object.keys( this.tiltToPillIndex ) as GyroTilt[] )
      .find( ( tilt ) => this.tiltToPillIndex[tilt] === index );
    return letter ? `${ letter.charAt( 0 ).toUpperCase() } - ${ pill }` : pill;
  }

  // --- History ---

  onHistoryClick ( query: string ): void {
    this.query = query;
    this.navigate( query );
  }

  clearHistory (): void {
    this.searchHistory = [];
    try { localStorage.removeItem( this.HISTORY_KEY ); } catch { /* ignore */ }
  }

  // --- Pill / drill-down ---

  onPillClick ( pill: string ): void {
    const base = String( this.query || '' ).trim();
    if ( !base ) return;
    const nextContext = this.activeContext === pill ? '' : pill;
    this.activeContext = nextContext;
    this.syncBreadcrumb();
    this.resultIndex = 0;
    this.selectedResultIndex = 0;
    this.highlightedPill = '';
    this.activeView = 'result';
    this.navigate( base, nextContext || null );
  }

  openCardDetail ( index: number ): void {
    if ( index < 0 || index >= this.allCards.length ) return;
    this.resultIndex = index;
    this.viewingGroundedAnswer = false;
    this.currentCard = this.allCards[index] ?? null;
    this.activeView = 'detail';
  }

  backFromResultView (): void {
    if ( this.activeView === 'detail' ) {
      this.activeView = 'booklet';
      return;
    }
    this.resetToSearch();
  }

  /** Move to the previous result, or return to Home from the first result. */
  onPreviousResult (): void {
    if ( this.activeView === 'detail' ) {
      this.backFromResultView();
      return;
    }

    if ( this.viewingGroundedAnswer ) {
      this.resetToSearch();
      return;
    }

    if ( this.resultIndex === 0 ) {
      if ( this.isQuestionMode && this.questionAnswerText ) {
        this.viewingGroundedAnswer = true;
        return;
      }
      this.resetToSearch();
      return;
    }

    this.resultIndex--;
    this.currentCard = this.allCards[this.resultIndex] ?? null;
  }

  /** Move to the next result when one is available. */
  onNextResult (): void {
    if ( this.activeView === 'detail' ) return;

    if ( this.viewingGroundedAnswer ) {
      this.viewingGroundedAnswer = false;
      return;
    }

    const max = this.allCards.length - 1;
    if ( this.resultIndex >= max ) return;

    this.resultIndex++;
    this.currentCard = this.allCards[this.resultIndex] ?? null;
  }

  // --- Swipe ---

  onSwipeLeft (): void {
    if ( this.showEntityCard ) return;
    this.onNextResult();
  }

  onSwipeRight (): void {
    if ( this.showEntityCard ) return;
    this.onPreviousResult();
  }

  onSwipeUp (): void {
    if ( this.highlightedPill ) this.onPillClick( this.highlightedPill );
  }

  onSwipeDown (): void {
    if ( this.activeContext ) {
      this.activeContext = '';
      this.syncBreadcrumb();
      this.resultIndex = 0;
      this.selectedResultIndex = 0;
      this.navigate( this.query, null );
    }
  }

  // --- Gyroscope ---

  async enableGyroscope (): Promise<void> {
    const ok = await this.gyroscope.enable();
    if ( !ok ) return;
    this.gyroEnabled = true;
    this.gyroSub = this.gyroscope.tilt$.subscribe( ( tilt ) => this.onTilt( tilt ) );
  }

  private onTilt ( tilt: GyroTilt ): void {
    this.clearGyroTimer();
    const idx = this.tiltToPillIndex[tilt] ?? -1;
    const pills = this.currentPills;
    this.highlightedPill = idx >= 0 && pills[idx] ? pills[idx] : '';
    if ( this.highlightedPill ) {
      this.gyroHoldTimer = setTimeout( () => {
        if ( this.highlightedPill ) this.onPillClick( this.highlightedPill );
      }, this.GYRO_HOLD_MS );
    }
  }

  private clearGyroTimer (): void {
    if ( this.gyroHoldTimer !== null ) {
      clearTimeout( this.gyroHoldTimer );
      this.gyroHoldTimer = null;
    }
  }

  private startLoadingTimer (): void {
    this.stopLoadingTimer();
    this.loadingStartedAtMs = Date.now();
    this.loadingElapsedMs = 0;
    this.loadingTimer = setInterval( () => {
      if ( this.loadingStartedAtMs === null ) return;
      this.loadingElapsedMs = Date.now() - this.loadingStartedAtMs;
      // "Let me know when it's ready" once a search has run 8 seconds.
      if ( this.loadingElapsedMs >= 8000 && ( this.isLoading || this.isRefining ) ) this.notifyOffer = true;
    }, 100 );
  }

  private stopLoadingTimer ( finalElapsedMs?: number ): void {
    if ( this.loadingTimer !== null ) {
      clearInterval( this.loadingTimer );
      this.loadingTimer = null;
    }

    if ( typeof finalElapsedMs === 'number' ) {
      this.loadingElapsedMs = finalElapsedMs;
      this.lastResponseMs = finalElapsedMs;
    } else if ( this.loadingStartedAtMs !== null ) {
      const elapsed = Date.now() - this.loadingStartedAtMs;
      this.loadingElapsedMs = elapsed;
      this.lastResponseMs = elapsed;
    }

    this.loadingStartedAtMs = null;
  }

  /** A "Store page" action: searches the shop's name, which opens its store page. */
  openSearchAction ( action: FindAction ): void {
    const q = String( action.searchQuery || '' ).trim();
    if ( !q ) return;
    this.query = q;
    this.navigate( q );
  }

  private navigate ( q: string, context?: string | null ): void {
    this.router.navigate( [], {
      relativeTo: this.route,
      queryParams: {
        query: q,
        context: String( context || '' ).trim() || null
      },
      queryParamsHandling: 'merge'
    } );
  }

  private syncBreadcrumb (): void {
    const base = String( this.query || '' ).trim();
    const context = String( this.activeContext || '' ).trim();
    this.breadcrumb = [base, context].filter( Boolean );
  }

  private loadHistory (): void {
    try {
      const raw = localStorage.getItem( this.HISTORY_KEY );
      this.searchHistory = raw ? JSON.parse( raw ) : [];
    } catch {
      this.searchHistory = [];
    }
  }

  private saveToHistory ( query: string ): void {
    this.searchHistory = [query, ...this.searchHistory.filter( q => q !== query )].slice( 0, this.HISTORY_MAX );
    try {
      localStorage.setItem( this.HISTORY_KEY, JSON.stringify( this.searchHistory ) );
    } catch { /* ignore */ }
  }

  private runSearch ( query: string, resetBreadcrumb: boolean, contextOverride?: string | null ): void {
    if ( resetBreadcrumb ) this.breadcrumb = [];
    const normalizedContext = String( ( contextOverride ?? this.activeContext ) || '' ).trim();
    this.activeContext = normalizedContext;
    this.syncBreadcrumb();
    this.isLoading = true;
    this.isRefining = false;
    this.searchStage = 'planning';
    this.checkingPageCount = 0;
    this.clearNotifyOffer();
    this.startLoadingTimer();
    this.errorMessage = '';
    // Switch to result view immediately so the loading spinner shows there
    if ( this.activeView === 'search' ) {
      this.activeView = 'result';
      this.result = null;
      this.updateCards();
    }

    // Headlines from feeds the backend can't reach (ESPN) load in the
    // browser alongside the search, and are merged into an RSS response.
    const extraHeadlines = this.headlineFeeds.extraHeadlines( this.headlineFeeds.sectionForQuery( query ) );
    const searchId = ++this.searchId;

    this.cancelAddressShare();
    this.clearEntity();
    // A pill narrows the search, so it doesn't bring back the same card
    // ("seahawks" + "tickets" shows ticket results). The one exception is a
    // pill that names what the thing is: "madrona" + "venture capital" is
    // Madrona the firm, so its company card shows, as if typed in full.
    {
      const entityQuery = normalizedContext ? `${query} ${normalizedContext}` : query;
      this.entitySub = this.findExperienceService.detectEntity( entityQuery ).subscribe( {
        next: ( response ) => {
          const entity = response?.entity ?? null;
          // A kind of card this player hadn't seen before earns a badge.
          const unlock = this.awardsService.applyAward( response?.score );
          if ( unlock && !this.pendingAwardUnlock ) this.pendingAwardUnlock = unlock;
          if ( searchId !== this.searchId || !entity ) return;
          if ( normalizedContext && entity.type !== 'corporation' && entity.type !== 'company' ) return;
          if ( !this.isBusinessEntity( entity ) ) {
            this.entity = entity;
            return;
          }
          // A store or restaurant card is about the nearest location, so this
          // is when Find asks for the position (once: the browser remembers
          // the answer and requestPosition keeps it for the session).
          this.requestPosition().then( ( position ) => {
            if ( searchId !== this.searchId ) return;
            this.entityPosition = position;
            this.entity = entity;
          } );
        },
        // No card: the normal results show as before.
        error: () => { },
      } );
    }

    this.resolveCoordinatesForQuery( query ).then( ( coords ) => {
      let gotFinal = false;
      this.findExperienceService.searchStream( {
        query,
        context: normalizedContext || null,
        maxResults: 16,
        latitude: coords?.latitude ?? null,
        longitude: coords?.longitude ?? null,
        // Daily Find: searches while playing today's question count toward it.
        dailyDate: this.dailyService.playingDate
      } ).subscribe( {
        next: ( event ) => {
          // A newer search started; this one's messages no longer apply.
          if ( searchId !== this.searchId ) return;
          if ( event.type === 'stage' ) {
            this.searchStage = event.stage;
            if ( event.stage === 'checking' ) this.checkingPageCount = event.pageCount || 0;
            return;
          }
          if ( event.type === 'results' ) {
            this.applyResultsPreview( event.response );
            return;
          }
          gotFinal = true;
          const response = event.response;
          if ( !response?.rssBacked ) {
            this.applySearchResponse( response, query );
            return;
          }
          extraHeadlines.then( ( extra ) => {
            // A newer search started while the feeds loaded.
            if ( searchId !== this.searchId ) return;
            this.applySearchResponse( this.headlineFeeds.merge( response, extra ), query );
          } );
        },
        error: ( err ) => {
          if ( searchId !== this.searchId ) return;
          this.showSearchError( err?.error?.message || err?.message );
        },
        // The stream ended without the full response (connection dropped).
        complete: () => {
          if ( !gotFinal && searchId === this.searchId ) this.showSearchError();
        }
      } );
    } );
  }

  get showEntityCard (): boolean {
    return !!this.entity && !this.entityDismissed && this.activeView === 'result';
  }

  /** The count beside "More results"; none until the normal search is back. */
  get entityMoreCount (): number | null {
    return this.isLoading ? null : this.result?.results?.length || null;
  }

  /** A Watch started inside a card: History lists it like any other watch. */
  onEntityWatched ( watch: FindWatch ): void {
    this.watches = [ watch, ...this.watches.filter( item => item.id !== watch.id ) ];
    this.writeFlag( this.HAS_WATCHES_KEY, true );
  }

  get entityFooterNote (): string {
    if ( this.entity?.type === 'word' ) return 'Definitions from Wiktionary · CC BY-SA';
    if ( this.entity?.type === 'guide' ) return 'A 16Ahead guide to independent shops · reviewed by our team';
    if ( this.entity?.type === 'sports' ) return 'Scores and stats from ESPN';
    if ( this.entity?.type === 'game' ) return 'Schedule, scores and stats from ESPN';
    if ( this.entity?.type === 'shop' ) return 'Products and prices from 16Ahead Store';
    if ( this.entity?.type === 'company' || this.entity?.type === 'product' ) return 'Taliferro Tech · first-party listing';
    // A company Wikidata doesn't know is read from its own website (id "site:<domain>").
    if ( this.entity?.type === 'corporation' && this.entity.id.startsWith( 'site:' ) ) return `Facts from ${ this.entity.id.slice( 5 ) }, the company's own website`;
    if ( this.entity?.type === 'corporation' ) return 'Facts from Wikidata and the SEC · market data from Yahoo Finance and Nasdaq';
    if ( this.entity?.type === 'item' ) return 'Prices from store pages, which may have changed · scores from the reviewers';
    if ( this.isRegionEntity( this.entity ) ) return 'Facts from Wikidata · weather from Open-Meteo';
    if ( this.entity?.type === 'movie' ) return 'Ratings via OMDb · box office and cast from Wikidata';
    if ( this.entity?.type === 'tv' ) return 'Ratings via OMDb · episodes from TVmaze';
    if ( this.entity?.type === 'artist' && this.entity.id.startsWith( 'tm.' ) ) return 'A Taliferro Music artist';
    if ( this.entity?.type === 'artist' || this.entity?.type === 'album' || this.entity?.type === 'song' ) return 'Facts from Wikidata · tracks and previews from Apple Music';
    if ( this.entity?.type === 'restaurant' ) return 'Hours, photos and reviews from Google · videos from YouTube';
    if ( this.entity?.type === 'store' && this.entity.id.startsWith( 'listing:' ) ) return 'A shop in the 16Ahead Store guides · hours, photos and reviews from Google when it has a storefront';
    if ( this.entity?.type === 'store' ) return 'Hours, photos and reviews from Google · products from the store';
    return 'Hours, locations and ratings from Google';
  }

  /** A store, restaurant or local service: the card is about the nearest location. */
  isBusinessEntity ( entity: FindEntity | null ): boolean {
    return entity?.type === 'store' || entity?.type === 'restaurant' || entity?.type === 'service';
  }

  isRegionEntity ( entity: FindEntity | null ): boolean {
    return entity?.type === 'country' || entity?.type === 'state' || entity?.type === 'city';
  }

  /** A card's own search ("Convert USD to JPY"): run it like a typed one. */
  searchFromCard ( query: string ): void {
    this.query = query;
    this.onSubmit();
  }

  /** "More results" swaps the card for the normal results (or their loading spinner). */
  showAllResults (): void {
    this.entityDismissed = true;
  }

  private clearEntity (): void {
    this.entitySub?.unsubscribe();
    this.entity = null;
    this.entityDismissed = false;
  }

  private clearNotifyOffer (): void {
    this.notifyOffer = false;
    this.notifyWhenReady = false;
  }

  /** "Let me know when it's ready": a browser notification too, if allowed. */
  requestReadyNotice (): void {
    this.notifyWhenReady = true;
    try {
      if ( typeof Notification !== 'undefined' && Notification.permission === 'default' ) void Notification.requestPermission();
    } catch { /* not supported */ }
  }

  /** The search finished while the person was in another tab. */
  private announceReady ( query: string ): void {
    if ( !this.notifyWhenReady ) return;
    this.notifyWhenReady = false;
    this.notifyOffer = false;
    if ( typeof document === 'undefined' || !document.hidden ) return;
    this.titleBeforeReady = document.title;
    document.title = `Ready: ${ query } · Find`;
    this.sound.playSound( 'notification' );
    try {
      if ( typeof Notification !== 'undefined' && Notification.permission === 'granted' ) {
        const notice = new Notification( 'Your Find is ready', { body: query, icon: '/assets/brand/products/png/light/11-find.png' } );
        notice.onclick = () => { window.focus(); notice.close(); };
      }
    } catch { /* not supported */ }
    const restore = () => {
      if ( document.hidden ) return;
      document.title = this.titleBeforeReady;
      document.removeEventListener( 'visibilitychange', restore );
    };
    document.addEventListener( 'visibilitychange', restore );
  }

  private showSearchError ( message?: string ): void {
    this.clearNotifyOffer();
    this.isLoading = false;
    this.isRefining = false;
    this.stopLoadingTimer();
    this.result = null;
    this.updateCards();
    this.activeView = 'search';
    this.selectedResultIndex = 0;
    this.errorMessage = message || 'Find could not produce a result right now.';
    this.syncConversionState( null );
  }

  /**
   * Results first: the web search's cards show while Find checks the pages.
   * Questions wait for their answer, which is the point of those searches.
   * Nothing is saved, rated or awarded until the full response arrives.
   */
  private applyResultsPreview ( response: FindSearchResponse ): void {
    if ( !this.isLoading || response.queryType === 'question' || !response.results?.length ) return;
    this.isLoading = false;
    this.isRefining = true;
    this.result = response;
    this.watchMessage = '';
    this.followup = null;
    this.followupText = '';
    this.syncConversionState( null );
    this.selectedResultIndex = 0;
    this.resultIndex = 0;
    this.updateCards();
    void this.fillLocationDistancesIfAllowed();
    this.highlightedPill = '';
    this.activeView = 'result';
  }

  private applySearchResponse ( response: FindSearchResponse, query: string ): void {
    this.announceReady( query );
    this.clearNotifyOffer();
    // The card someone is reading stays in front when the details arrive.
    const readingUrl = this.isRefining ? String( this.currentCard?.url || '' ) : '';
    this.isRefining = false;
    this.isLoading = false;
    this.stopLoadingTimer( response?.timings?.totalMs );
    this.result = response || null;
    this.watchMessage = '';
    this.followup = null;
    this.followupText = '';
    this.syncConversionState( response?.conversion || null );
    this.selectedResultIndex = Math.max( 0, Math.min( response.selectedIndex || 0, ( response.results?.length || 1 ) - 1 ) );
    this.resultIndex = this.selectedResultIndex;
    this.updateCards();
    if ( readingUrl ) {
      const stillThere = this.allCards.findIndex( card => card.url === readingUrl );
      if ( stillThere >= 0 ) {
        this.resultIndex = stillThere;
        this.currentCard = this.allCards[stillThere];
      }
    }
    void this.fillLocationDistancesIfAllowed();
    this.highlightedPill = '';
    this.activeView = 'result';
    this.saveToHistory( query );
    // Find Score: the backend's points when it scored the search, else the
    // old on-device count.
    this.answerImagesShown = false;
    this.resultAward = response?.score || null;
    this.dailyService.noteSearch( response?.daily );
    const newlyUnlocked = response?.score ? this.awardsService.applyAward( response.score ) : this.awardsService.recordSearch();
    if ( newlyUnlocked ) this.pendingAwardUnlock = newlyUnlocked;
    const isLocalResult = response?.queryType === 'local';
    const localHasRealWebsite = isLocalResult && !this.isGoogleMapsUrl( response.results?.[0]?.url );
    // RSS headlines already carry the publisher's own summary.
    if ( response?.queryType !== 'question' && response?.queryType !== 'weather' && response?.queryType !== 'conversion' && response?.queryType !== 'movie' && !this.isHeadlineMode && ( !isLocalResult || localHasRealWebsite ) ) {
      this.loadSummary();
    }
    // The address bar becomes the result's short link once the page settles.
    this.scheduleAddressShare( query );
  }

  // Geolocation is requested only for location-shaped queries (including the
  // Weather shortcut), never on page load, and the granted position is cached for the rest of the
  // session so the browser prompt doesn't reappear on every search. A
  // denied/unsupported/timed-out request resolves to null rather than
  // rejecting, so the query still runs (without coordinates) instead of
  // blocking — the backend falls back to normal search if location is absent and the
  // search falls through to a normal result.
  private resolveCoordinatesForQuery ( query: string ): Promise<{ latitude: number; longitude: number } | null> {
    if ( !this.useLocationEverywhere && !this.NEAR_ME_PATTERN.test( query ) && !this.EAT_OUT_PATTERN.test( query.trim() ) && !this.LOCATIONLESS_WEATHER_PATTERN.test( query ) ) return Promise.resolve( null );
    return this.requestPosition();
  }

  private requestPosition (): Promise<{ latitude: number; longitude: number } | null> {
    if ( this.lastKnownPosition ) return Promise.resolve( this.lastKnownPosition );
    if ( typeof navigator === 'undefined' || !navigator.geolocation ) return Promise.resolve( null );

    return new Promise( ( resolve ) => {
      const timeoutId = setTimeout( () => resolve( null ), 8000 );
      navigator.geolocation.getCurrentPosition(
        ( position ) => {
          clearTimeout( timeoutId );
          this.lastKnownPosition = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude
          };
          resolve( this.lastKnownPosition );
        },
        () => {
          clearTimeout( timeoutId );
          resolve( null );
        },
        { timeout: 8000, maximumAge: 5 * 60 * 1000 }
      );
    } );
  }

  private syncConversionState ( conversion: FindConversionResult | null ): void {
    if ( !conversion ) {
      this.conversionAmount = 0;
      this.conversionAmountText = '0';
      this.conversionOutputAmount = null;
      this.conversionInputUnit = '';
      this.conversionOutputUnit = '';
      this.conversionRate = null;
      this.conversionRateUpdatedAt = '';
      this.conversionSource = '';
      this.conversionBaseInputUnit = '';
      this.conversionBaseOutputUnit = '';
      this.conversionBaseRate = null;
      this.conversionRates = {};
      return;
    }
    this.conversionAmount = conversion.inputAmount;
    this.conversionAmountText = String( conversion.inputAmount );
    this.conversionOutputAmount = conversion.outputAmount;
    this.conversionInputUnit = this.normalizeConversionUnit( conversion.inputUnit );
    this.conversionOutputUnit = this.normalizeConversionUnit( conversion.outputUnit );
    this.conversionRate = conversion.rate ?? null;
    this.conversionRateUpdatedAt = conversion.rateUpdatedAt || '';
    this.conversionSource = conversion.source || '';
    this.conversionBaseInputUnit = this.conversionInputUnit;
    this.conversionBaseOutputUnit = this.conversionOutputUnit;
    this.conversionBaseRate = this.conversionRate;
    this.conversionRates = conversion.rates || {};
  }

  private calculateConversion (): void {
    if ( !this.conversion ) return;
    if ( this.conversionCategory === 'currency' ) {
      this.conversionOutputAmount = this.conversionRate === null
        ? null
        : this.conversionAmount * this.conversionRate;
      return;
    }

    const category = this.conversionCategory;
    const input = this.unitFactor( category, this.conversionInputUnit );
    const output = this.unitFactor( category, this.conversionOutputUnit );
    if ( input === null || output === null ) {
      this.conversionOutputAmount = null;
      return;
    }
    if ( category === 'temperature' ) {
      const from = this.conversionInputUnit;
      const to = this.conversionOutputUnit;
      const celsius = from === 'F' ? ( this.conversionAmount - 32 ) * 5 / 9 : from === 'K' ? this.conversionAmount - 273.15 : this.conversionAmount;
      this.conversionOutputAmount = to === 'F' ? celsius * 9 / 5 + 32 : to === 'K' ? celsius + 273.15 : celsius;
      return;
    }
    this.conversionOutputAmount = this.conversionAmount * input / output;
  }

  private refreshCurrencyRate (): void {
    if ( this.conversionCategory !== 'currency' ) return;
    if ( this.conversionInputUnit === this.conversionBaseInputUnit && this.conversionOutputUnit === this.conversionBaseOutputUnit ) {
      this.conversionRate = this.conversionBaseRate;
      return;
    }
    if ( this.conversionInputUnit === this.conversionBaseOutputUnit && this.conversionOutputUnit === this.conversionBaseInputUnit && this.conversionBaseRate ) {
      this.conversionRate = 1 / this.conversionBaseRate;
      return;
    }
    // Backend conversions carry every supported currency's rate against the
    // original input, so any pair can be worked out from those two.
    const inputRate = this.conversionRates[this.conversionInputUnit];
    const outputRate = this.conversionRates[this.conversionOutputUnit];
    if ( inputRate && outputRate ) {
      this.conversionRate = outputRate / inputRate;
      return;
    }
    this.conversionRate = null;
  }

  private normalizeConversionUnit ( value: string ): string {
    const normalized = String( value || '' ).trim().toLowerCase();
    const aliases: Record<string, string> = {
      dollar: 'USD', dollars: 'USD', usd: 'USD',
      cad: 'CAD', eur: 'EUR', euro: 'EUR', euros: 'EUR',
      gbp: 'GBP',
      jpy: 'JPY', yen: 'JPY', aud: 'AUD', cny: 'CNY', yuan: 'CNY',
      chf: 'CHF', mxn: 'MXN',
      fahrenheit: 'F', celsius: 'C',
      mile: 'mi', miles: 'mi', kilometer: 'km', kilometers: 'km',
      pound: 'lb', pounds: 'lb', poundmass: 'lb', kilogram: 'kg', kilograms: 'kg',
      inch: 'in', inches: 'in', centimeter: 'cm', centimeters: 'cm',
      foot: 'ft', feet: 'ft', meter: 'm', meters: 'm',
      gallon: 'gal', gallons: 'gal', liter: 'l', liters: 'l',
    };
    return aliases[normalized] || String( value || '' ).trim();
  }

  private unitFactor ( category: FindConversionCategory | null, unit: string ): number | null {
    const option = this.conversion?.unitOptions?.find( item => item.value === unit );
    if ( option?.factor !== undefined ) return option.factor;
    const factors: Record<string, Record<string, number>> = {
      distance: { mi: 1609.344, km: 1000 },
      weight: { lb: 0.45359237, kg: 1 },
      length: { in: 0.0254, cm: 0.01, ft: 0.3048, m: 1 },
      volume: { gal: 3.785411784, l: 1 },
    };
    return category && category !== 'temperature' && category !== 'currency'
      ? factors[category]?.[unit] ?? null
      : 1;
  }
}
