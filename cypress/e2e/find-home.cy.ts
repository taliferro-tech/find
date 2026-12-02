/**
 * End-to-end coverage of every clickable element on the Find home screen:
 * the search submit button, all five quick-action chips, and all five
 * bottom tabs. The backend (/find/search, /find/summarize) is a shared
 * service outside this repo, so every test stubs it with cy.intercept
 * rather than hitting the real API or a local emulator.
 */

function stubSummarize (): void {
  cy.intercept( 'POST', '**/find/summarize', { answer: '' } ).as( 'summarize' );
}

// The card lookup (/find/entity) and the awards calls (score/profile,
// score/import) used to reach the live API. The live entity response carries a
// "new kind of card" badge, whose overlay popped up over the tab bar after
// runSearch had already dismissed the first award (failed 2026-11-27 evening,
// passed an hour earlier). No card, and failed awards calls, keep the app on
// its local awards as it is offline. Tests that need a card stub /find/entity
// themselves; a later intercept wins.
beforeEach( () => {
  cy.intercept( 'POST', '**/find/entity', { entity: null } ).as( 'noEntity' );
  cy.intercept( 'POST', '**/find/score/**', { statusCode: 503, body: {} } ).as( 'score' );
} );

function stubSearch ( response: Record<string, unknown> ): void {
  cy.intercept( 'POST', '**/find/search', response ).as( 'search' );
}

function stubGeolocation ( win: Cypress.AUTWindow ): void {
  cy.stub( win.navigator.geolocation, 'getCurrentPosition' ).callsFake( ( success: PositionCallback ) => {
    success( { coords: { latitude: 47.6, longitude: -122.3 } } as GeolocationPosition );
  } );
}

function entityResponse ( query: string, results?: Record<string, unknown>[] ) {
  return {
    success: true,
    query,
    normalizedQuery: query,
    queryType: 'entity',
    selectedIndex: 0,
    results: results ?? [ {
      rank: 1,
      title: 'Example Result',
      summary: 'An example summary.',
      url: 'https://example.com/result',
      displayUrl: 'example.com',
      imageUrl: '',
      sourceType: 'publisher',
      confidence: 0.92,
      pills: [ 'Alpha', 'Beta' ],
    } ],
  };
}

function weatherResponse ( query: string ) {
  return {
    success: true,
    query,
    normalizedQuery: query,
    queryType: 'weather',
    results: [],
    selectedIndex: 0,
    weather: {
      location: 'Seattle, WA',
      tempF: 62,
      feelsLikeF: 60,
      condition: 'cloudy',
      description: 'Mostly cloudy',
      iconUrl: '',
      humidity: 70,
      windMph: 5,
    },
  };
}

function localResponse ( query: string ) {
  return {
    success: true,
    query,
    normalizedQuery: query,
    queryType: 'local',
    selectedIndex: 0,
    results: [ {
      rank: 1,
      title: 'Corner Cafe',
      summary: 'Cafe · 123 Main St',
      url: 'https://example.com/cafe',
      displayUrl: 'example.com',
      imageUrl: '',
      sourceType: 'publisher',
      confidence: 0.9,
      pills: [ 'Cafe' ],
    } ],
  };
}

function conversionResponse ( query: string ) {
  return {
    success: true,
    query,
    normalizedQuery: query,
    queryType: 'conversion',
    results: [],
    selectedIndex: 0,
    conversion: {
      category: 'currency',
      inputAmount: 100,
      inputUnit: 'USD',
      outputAmount: 92,
      outputUnit: 'EUR',
      rate: 0.92,
      source: 'test-provider',
    },
  };
}

/**
 * Cypress resets localStorage before every test, so each test's first real
 * search always crosses the 1-search "Rebel" award threshold, popping a
 * full-screen unlock overlay that covers the bottom tab bar. Dismiss it if
 * present so later clicks in the same test aren't blocked by it.
 */
function dismissAwardOverlayIfPresent (): void {
  cy.get( 'body' ).then( ( $body ) => {
    if ( $body.find( '.find-award-unlock__continue' ).length ) {
      cy.get( '.find-award-unlock__continue' ).click();
    }
  } );
}

/** Types a query into the home search box, submits it, and waits for the stubbed response. */
function runSearch ( query: string, response: Record<string, unknown> ): void {
  stubSearch( response );
  cy.visit( '/' );
  cy.get( '#findQuery' ).type( query );
  cy.get( '.find-search-screen .find-submit' ).click();
  cy.wait( '@search' );
  // The result screen opens with a loading spinner before the response is
  // applied, so its being visible isn't enough. The spinner clears in the same
  // pass that sets the award overlay, so once it's gone the overlay check
  // below can't miss it.
  cy.get( '[data-cy="find-result-shell"]' ).should( 'be.visible' );
  cy.get( '.find-result-loading' ).should( 'not.exist' );
  dismissAwardOverlayIfPresent();
}

describe( 'Find home - buttons and navigation', () => {
  beforeEach( () => {
    stubSummarize();
  } );

  it( 'loads the search screen', () => {
    cy.visit( '/' );
    cy.get( '[data-cy="find-search-shell"]' ).should( 'be.visible' );
  } );

  // --- 1. The "Find" search button ---

  it( 'submits the typed query and shows the result', () => {
    runSearch( 'sushi in seattle', entityResponse( 'sushi in seattle' ) );

    cy.get( '[data-cy="find-result-shell"]' ).should( 'be.visible' );
    cy.contains( '.find-card-title', 'Example Result' ).should( 'be.visible' );
  } );

  // --- 12. The platform menu ---

  it( 'opens the platform menu from the search screen', () => {
    cy.visit( '/' );
    cy.get( '.platform-menu-trigger' ).click();
    cy.get( '.um-panel[role="dialog"]' ).should( 'be.visible' );
  } );

  // --- 2-6. The five quick-action chips ---

  it( 'runs a News search from the News quick action', () => {
    stubSearch( entityResponse( "Today's News" ) );
    cy.visit( '/' );
    cy.get( '[aria-label="Search News"]' ).click();
    cy.wait( '@search' ).its( 'request.body.query' ).should( 'eq', "Today's News" );
  } );

  it( 'requests geolocation and forwards coordinates for the Weather quick action', () => {
    stubSearch( weatherResponse( 'weather' ) );
    cy.visit( '/', { onBeforeLoad: stubGeolocation } );
    cy.get( '[aria-label="Search Weather"]' ).click();
    cy.wait( '@search' ).its( 'request.body' ).should( 'deep.include', { latitude: 47.6, longitude: -122.3 } );
    cy.get( '.find-weather-card__location' ).should( 'contain.text', 'Seattle' );
  } );

  it( 'runs a sports search from the Sports quick action', () => {
    stubSearch( entityResponse( 'sports news' ) );
    cy.visit( '/' );
    cy.get( '[aria-label="Search Sports"]' ).click();
    cy.wait( '@search' ).its( 'request.body.query' ).should( 'eq', 'sports news' );
  } );

  it( 'runs a currency search and renders the conversion card from the Conversion quick action', () => {
    stubSearch( conversionResponse( '100 USD to EUR' ) );
    cy.visit( '/' );
    cy.get( '[aria-label="Search Conversion"]' ).click();
    cy.wait( '@search' );
    cy.get( '.find-conversion-card' ).should( 'be.visible' );
    cy.get( '.find-conversion-card__amount--output' ).should( 'contain.text', '92' );
  } );

  it( 'requests geolocation and returns local results from the Restaurants quick action', () => {
    stubSearch( localResponse( 'restaurants near me' ) );
    cy.visit( '/', { onBeforeLoad: stubGeolocation } );
    cy.get( '[aria-label="Search Restaurants"]' ).click();
    cy.wait( '@search' ).its( 'request.body' ).should( 'deep.include', {
      query: 'restaurants near me', latitude: 47.6, longitude: -122.3,
    } );
    cy.contains( '.find-card-title', 'Corner Cafe' ).should( 'be.visible' );
  } );

  it( 'shows a Shop quick action for TODD Market (it replaced Events, coming soon)', () => {
    cy.visit( '/' );
    cy.get( '[aria-label="Shop on 16Ahead Store"]' ).should( 'be.visible' ).and( 'not.be.disabled' );
    cy.get( '[aria-label="Events coming soon"]' ).should( 'not.exist' );
  } );

  // --- 7-11. The five bottom tab-bar buttons ---

  it( 'shows Guides before a search, All after one, and Home on the All page', () => {
    cy.visit( '/' );
    cy.get( '[data-cy="find-guides-tab"]' ).should( 'be.visible' ).and( 'have.attr', 'href', '/guides' );
    cy.get( '[aria-label="All results"]' ).should( 'not.exist' );

    runSearch( 'coffee', entityResponse( 'coffee', [
      { rank: 1, title: 'Result A', summary: 'First result.', url: 'https://example.com/a', displayUrl: 'example.com', imageUrl: '', sourceType: 'publisher', confidence: 0.9, pills: [] },
    ] ) );
    cy.get( '[data-cy="find-guides-tab"]' ).should( 'not.exist' );
    cy.get( '[aria-label="All results"]' ).click();
    cy.get( '[aria-label="Home"]' ).should( 'be.visible' );
  } );

  it( 'spins the Guides tab while the guides page loads', () => {
    cy.visit( '/' );
    // Keep the browser here (a listener on the document runs after the tab's own) so the loading state can be seen.
    cy.document().then( ( doc ) => doc.addEventListener( 'click', ( event ) => event.preventDefault() ) );
    cy.get( '[data-cy="find-guides-tab"]' ).click();
    cy.get( '[data-cy="find-guides-tab"]' ).should( 'have.class', 'find-tab--loading' ).find( '.fa-spin' ).should( 'exist' );
  } );

  it( 'opens all results from the All tab', () => {
    runSearch( 'coffee', entityResponse( 'coffee', [
      { rank: 1, title: 'Result A', summary: 'First result.', url: 'https://example.com/a', displayUrl: 'example.com', imageUrl: '', sourceType: 'publisher', confidence: 0.9, pills: [] },
      { rank: 2, title: 'Result B', summary: 'Second result.', url: 'https://example.com/b', displayUrl: 'example.com', imageUrl: '', sourceType: 'publisher', confidence: 0.8, pills: [] },
    ] ) );

    cy.get( '[aria-label="All results"]' ).click();
    cy.get( '[data-cy="find-grid-shell"]' ).should( 'be.visible' );
    cy.get( '.find-grid-card' ).should( 'have.length', 2 );
  } );

  it( 'shows a past search in the History tab', () => {
    runSearch( 'injera near me', localResponse( 'injera near me' ) );

    cy.get( '[aria-label="Search history"]' ).click();
    cy.get( '[data-cy="find-history-shell"]' ).should( 'be.visible' );
    cy.contains( '.find-history-list li', 'injera near me' ).should( 'be.visible' );
  } );

  it( 'shows the About panel from the Info tab', () => {
    cy.visit( '/' );
    cy.get( '[aria-label="About Find"]' ).click();
    cy.get( '[data-cy="find-info-shell"]' ).should( 'be.visible' );
    cy.contains( 'h2', 'About Find' ).should( 'be.visible' );
  } );

  it( 'shows the awards progress from the Awards tab', () => {
    cy.visit( '/' );
    cy.get( '[aria-label="Awards"]' ).click();
    cy.get( '[data-cy="find-awards-shell"]' ).should( 'be.visible' );
  } );

  it( 'lists a company\'s news in the card when News is pressed, instead of leaving Find', () => {
    cy.intercept( 'POST', '**/find/entity', { entity: { type: 'corporation', label: 'Company', id: 'Q182477', name: 'Nvidia', logoUrl: null } } ).as( 'entity' );
    cy.intercept( 'POST', '**/find/entity/section', ( req ) => {
      const section = req.body.section;
      if ( section === 'overview' ) {
        req.reply( { data: {
          context: 'Company', tags: [], meta: [], videos: [], panel: { kind: 'contact', label: 'Contact', contacts: [] }, tiles: [], chips: null, lists: [], more: [],
          actions: [ { kind: 'news', label: 'Latest news', shortLabel: 'News', url: 'https://news.google.com/search?q=Nvidia' } ],
        } } );
      } else if ( section === 'news' ) {
        req.reply( { data: { articles: [ { headline: 'Nvidia ships a new chip', description: '', source: 'cnbc.com', url: 'https://www.cnbc.com/nvidia-chip', imageUrl: null, published: null } ] } } );
      } else {
        req.reply( { data: null } );
      }
    } );
    runSearch( 'nvidia', entityResponse( 'nvidia' ) );
    cy.get( '[data-cy="find-company-news"]' ).should( 'not.exist' );
    cy.get( '[data-cy="find-company-news-button"]' ).filter( ':visible' ).click();
    cy.get( '[data-cy="find-company-news"]' ).should( 'be.visible' )
      .find( 'a.ec-news__item' ).should( 'have.attr', 'href', 'https://www.cnbc.com/nvidia-chip' )
      .and( 'contain', 'Nvidia ships a new chip' );
    cy.get( '[data-cy="find-company-news-button"]' ).filter( ':visible' ).click();
    cy.get( '[data-cy="find-company-news"]' ).should( 'not.exist' );
  } );

  it( 'asks for an optional comment after a rating and adds it to that rating', () => {
    cy.intercept( 'POST', '**/find/feedback', ( req ) => {
      req.reply( req.body.feedbackId ? { success: true, id: req.body.feedbackId } : { success: true, id: 'Fb123456789012' } );
    } ).as( 'feedback' );
    runSearch( 'kitchenaid water filter', entityResponse( 'kitchenaid water filter' ) );
    cy.contains( '.find-footer__pill', 'Poor' ).click();
    cy.wait( '@feedback' ).its( 'request.body' ).should( 'include', { rating: 'poor', query: 'kitchenaid water filter' } );
    cy.get( '[data-cy="find-feedback-comment"]' ).should( 'be.visible' ).find( 'input' ).type( 'The picture disappeared' );
    cy.get( '[data-cy="find-feedback-comment"] button' ).click();
    cy.wait( '@feedback' ).its( 'request.body' ).should( 'deep.equal', { feedbackId: 'Fb123456789012', comment: 'The picture disappeared' } );
    cy.get( '.find-footer' ).should( 'contain', 'Thanks for the feedback.' );
  } );

  it( 'leads a city and category search with its guide, and a shop searches it in Find', () => {
    const shop = ( name: string ) => ( { name, city: 'Seattle', domain: `${ name.toLowerCase() }.com`, url: `https://${ name.toLowerCase() }.com`, imageUrl: null, summary: `${ name } sells gifts.` } );
    cy.intercept( 'POST', '**/find/entity', { entity: { type: 'guide', label: '16Ahead guide', id: '/guides/seattle-wa/gifts', name: 'Independent gift shops in Seattle, Washington', logoUrl: null } } ).as( 'entity' );
    cy.intercept( 'POST', '**/find/entity/section', ( req ) => {
      req.reply( req.body.section !== 'guide' ? { data: null } : { data: {
        path: '/guides/seattle-wa/gifts', url: 'https://find.16ahead.com/guides/seattle-wa/gifts', title: 'Independent gift shops in Seattle, Washington',
        city: 'Seattle', state: 'Washington', category: 'Gifts', kind: 'shop', emoji: '🎁', colors: { background: '#fde8ef', ink: '#a3264f', end: '#fbd3e1' },
        count: 8, countLabel: '8 shops', intro: 'Seattle gift shops our team picked.', reviewed: 'November 6, 2026', addShopUrl: 'https://16ahead.store/sell',
        shops: [ 'Alair', 'Fireworks', 'Kobo', 'Ugly', 'Zoo', 'Glasshouse', 'Milagros', 'Yube' ].map( shop ),
      } } );
    } );
    runSearch( 'gifts seattle', entityResponse( 'gifts seattle' ) );
    cy.get( '[data-cy="find-entity-card"]' ).should( 'contain', 'Independent gift shops in Seattle, Washington' ).and( 'contain', 'Seattle gift shops our team picked.' );
    cy.get( '[data-cy="find-guide-shops"] li' ).should( 'have.length', 6 );
    cy.get( '[data-cy="find-guide-open"]' ).should( 'have.attr', 'href', '/guides/seattle-wa/gifts' ).and( 'contain', '2 more' );
    cy.get( '[data-cy="find-entity-more"]' ).should( 'contain', 'More results for “gifts seattle”' );
    stubSearch( entityResponse( 'Fireworks Seattle' ) );
    cy.get( '[data-cy="find-guide-shops"] li' ).eq( 1 ).find( '.gc-shop__main' ).click();
    cy.wait( '@search' ).its( 'request.body.query' ).should( 'eq', 'Fireworks Seattle' );
  } );

  it( 'shares a short link to the current result from the Share tab', () => {
    cy.intercept( 'POST', '**/find/share', { success: true, id: 'AbCdEfGhIj', url: 'https://find.16ahead.com/s/AbCdEfGhIj' } ).as( 'createShare' );
    runSearch( 'sushi in seattle', entityResponse( 'sushi in seattle' ) );

    cy.window().then( ( win ) => {
      const shareStub = cy.stub().resolves();
      // navigator.share may not exist in the test browser at all - assign
      // it directly rather than cy.stub(obj, 'method'), which requires the
      // method to already be present.
      ( win.navigator as unknown as { share: unknown } ).share = shareStub;
      cy.wrap( shareStub ).as( 'share' );
    } );

    // Share opens a panel: the short link first, then Share… as its own tap.
    cy.get( '[aria-label="Share result"]' ).click();
    cy.wait( '@createShare' ).its( 'request.body' ).should( 'include', { query: 'sushi in seattle', title: 'Example Result' } );
    cy.get( '.find-share-panel__link' ).should( 'have.value', 'https://find.16ahead.com/s/AbCdEfGhIj' );
    cy.contains( '.find-share-panel button', 'Share…' ).click();
    cy.get( '@share' ).should( 'have.been.calledWith', { title: 'Example Result', url: 'https://find.16ahead.com/s/AbCdEfGhIj' } );
    cy.get( '.find-share-panel' ).should( 'not.exist' );
  } );
} );
