import { fakeAsync, flush, flushMicrotasks, tick, TestBed } from '@angular/core/testing';
import { HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FindHomeComponent } from './find-home.component';
import { routes } from '../app.routes';
import { FindRankedResult, FindWatch, FindSearchResponse } from '../services/find-experience.service';

function makeResult(overrides: Partial<FindRankedResult> = {}): FindRankedResult {
  return {
    rank: 1,
    title: 'Example Result',
    summary: 'An example summary.',
    url: 'https://example.com/result',
    displayUrl: 'example.com',
    imageUrl: '',
    sourceType: 'publisher',
    confidence: 0.92,
    pills: ['Alpha', 'Beta'],
    ...overrides,
  };
}

function makeEntityResponse(query: string, overrides: Partial<FindSearchResponse> = {}): FindSearchResponse {
  return {
    success: true,
    query,
    normalizedQuery: query,
    queryType: 'entity',
    results: [makeResult()],
    selectedIndex: 0,
    ...overrides,
  };
}

function makeWeatherResponse(query: string): FindSearchResponse {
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

function makeLocalResponse(query: string): FindSearchResponse {
  return {
    success: true,
    query,
    normalizedQuery: query,
    queryType: 'local',
    results: [makeResult({ title: 'Corner Cafe', summary: 'Cafe · 123 Main St' })],
    selectedIndex: 0,
  };
}

function makeConversionResponse(query: string): FindSearchResponse {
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

function makeHeadlineResponse(query: string, results: FindRankedResult[]): FindSearchResponse {
  return {
    success: true,
    query,
    normalizedQuery: query,
    queryType: 'sports',
    rssBacked: true,
    results,
    selectedIndex: 0,
  };
}

describe('FindHomeComponent', () => {
  let harness: RouterTestingHarness;
  let component: FindHomeComponent;
  let http: HttpTestingController;
  let fetchSpy: jasmine.Spy;

  function root(): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  function byLabel(label: string): HTMLButtonElement {
    const el = root().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
    if (!el) throw new Error(`No element with aria-label "${label}"`);
    return el;
  }

  function submitButton(): HTMLButtonElement {
    return root().querySelector<HTMLButtonElement>('.find-search-screen .find-submit')!;
  }

  // Non-question/weather/conversion results trigger a follow-up
  // /find/summarize call for the top card; drain it if one was made.
  function drainSummarize(): void {
    for (const pending of http.match(r => r.url.endsWith('/find/summarize'))) {
      pending.flush({ answer: '' });
    }
    tick();
  }

  /** Types a query into the home search box and submits it, flushing the resulting HTTP call(s). */
  function runSearch(query: string, response: FindSearchResponse): void {
    component.query = query;
    harness.detectChanges();
    submitButton().click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    req.flush(response);
    tick();
    harness.detectChanges();
    drainSummarize();
  }

  beforeEach(async () => {
    localStorage.removeItem('find-history');
    localStorage.removeItem('find-awards-count');
    localStorage.removeItem('find-awards-unlocked');
    localStorage.removeItem('find-score-profile');
    localStorage.removeItem('find.useLocation');
    localStorage.removeItem('find.hasWatches');

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(routes),
      ],
    });

    http = TestBed.inject(HttpTestingController);

    // Results first: the page's search is a streamed text request. Tests keep
    // answering it with a plain response object, which the page reads the
    // same way it reads a backend that didn't stream (one JSON reply).
    const flushAsSent = TestRequest.prototype.flush;
    spyOn(TestRequest.prototype, 'flush').and.callFake(function (this: TestRequest, body: any, opts?: any) {
      const asText = this.request.responseType === 'text' && body !== null && typeof body === 'object';
      return flushAsSent.call(this, asText ? JSON.stringify(body) : body, opts);
    });

    // Browser-fetched headline feeds (ESPN): none unless a test says so.
    fetchSpy = spyOn(window, 'fetch').and.callFake(async () => ({ ok: false, status: 404, text: async () => '' }) as Response);

    spyOn(navigator.geolocation, 'getCurrentPosition').and.callFake((success: PositionCallback) => {
      success({ coords: { latitude: 47.6, longitude: -122.3 } } as GeolocationPosition);
    });

    harness = await RouterTestingHarness.create();
    component = (await harness.navigateByUrl('/', FindHomeComponent))!;
    harness.detectChanges();
  });

  afterEach(() => {
    // Every search also asks whether the query names one thing (an NFL
    // team); unless a test answers it, the answer is "no". A newer search
    // cancels the older question.
    for (const pending of http.match(r => r.url.endsWith('/find/entity'))) {
      if (!pending.cancelled) pending.flush({ entity: null });
    }
    // Opening Awards loads the Find Score profile; unless a test answers, the backend is away.
    // The Awards screen's crews: none unless a test says so.
    for (const pending of http.match(r => r.url.endsWith('/find/crews'))) {
      if (!pending.cancelled) pending.flush({ success: true, crews: [] });
    }
    // A team card's video row (loaded on its own): none unless a test says so.
    for (let round = 0; round < 3; round++) {
      for (const pending of http.match(r => r.url.endsWith('/find/entity/section') && r.body?.section === 'videos')) {
        if (!pending.cancelled) pending.flush({ data: null });
      }
    }
    // The home screen asks for today's Daily Find (for "Played today"): none unless a test says so.
    // (A failed local-emulator call retries the hosted API, so flush until none are left.)
    for (let round = 0; round < 3; round++) {
      for (const pending of http.match(r => r.url.endsWith('/find/daily'))) {
        if (!pending.cancelled) pending.flush({ success: true, daily: { available: false, date: '2026-11-17' } });
      }
      for (const pending of http.match(r => r.url.includes('/find/score/'))) {
        if (!pending.cancelled) pending.flush({ success: false }, { status: 503, statusText: 'Unavailable' });
      }
    }
    http.verify();
  });

  // --- Single-item results ---

  it('results first: cards show while pages are checked, and the card being read stays in front (2026-11-17)', fakeAsync(() => {
    const line = (message: unknown) => JSON.stringify(message) + '\n';
    const first = makeResult({ url: 'https://acme.example/', title: 'Acme Widgets', summary: 'Widgets made in Ohio.' });
    const second = makeResult({ url: 'https://wiki.example/acme', title: 'Acme history', summary: 'History of Acme.' });
    component.query = 'acme widgets';
    harness.detectChanges();
    submitButton().click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    const early = line({ type: 'stage', stage: 'planning' })
      + line({ type: 'results', query: 'acme widgets', queryType: 'entity', results: [first, second] })
      + line({ type: 'stage', stage: 'checking', pageCount: 2 });
    req.event({ type: HttpEventType.DownloadProgress, loaded: early.length, partialText: early } as any);
    tick();
    harness.detectChanges();

    const page: HTMLElement = harness.routeNativeElement!;
    expect(component.isLoading).toBeFalse();
    expect(component.isRefining).toBeTrue();
    expect(page.querySelector('.find-refining')?.textContent).toContain('Checking 2 pages');
    expect(page.querySelector('.find-footer')).toBeNull();
    expect(page.textContent).toContain('Acme Widgets');

    component.onNextResult();
    expect(component.currentCard?.url).toBe('https://wiki.example/acme');

    // The full response adds a result in front; the reader stays on the history page.
    const official = makeResult({ url: 'https://acme.example/about', title: 'About Acme' });
    const final = makeEntityResponse('acme widgets', { results: [official, { ...first, imageUrl: 'https://acme.example/og.png' }, second] });
    req.flush(early + line({ type: 'final', response: final }));
    tick();
    harness.detectChanges();
    drainSummarize();

    expect(component.isRefining).toBeFalse();
    expect(component.currentCard?.url).toBe('https://wiki.example/acme');
    expect(component.resultIndex).toBe(2);
    expect(page.querySelector('.find-refining')).toBeNull();
  }));

  it('a 1x1 placeholder from a site that blocks embedding counts as a broken image (2026-11-21)', () => {
    const url = 'https://images.example.com/photo.jpg';
    const tiny = { target: { naturalWidth: 1, naturalHeight: 1 } } as unknown as Event;
    const real = { target: { naturalWidth: 1200, naturalHeight: 630 } } as unknown as Event;
    component.onImageLoad( real, url );
    expect( component.isImageBroken( url ) ).toBeFalse();
    component.onImageLoad( tiny, url );
    expect( component.isImageBroken( url ) ).toBeTrue();
  });

  it('a company read from its own website credits that site, not Wikidata (2026-12-02)', () => {
    component.entity = { type: 'corporation', label: 'Investment firm', id: 'site:eastseattlepartners.com', name: 'East Seattle Partners', logoUrl: null } as any;
    expect( component.entityFooterNote ).toBe( "Facts from eastseattlepartners.com, the company's own website" );
    component.entity = { type: 'corporation', label: 'Venture capital firm', id: 'Q17083173', name: 'New Enterprise Associates', logoUrl: null } as any;
    expect( component.entityFooterNote ).toContain( 'Wikidata' );
  });

  it('a logo-sized picture is dropped from the big photo slot (2026-12-02)', () => {
    const url = 'https://eastseattlepartners.com/wp-content/themes/esp/images/east-seattle-partners.png';
    const photo = 'https://images.example.com/team.jpg';
    component.onHeroLoad( { target: { naturalWidth: 1200, naturalHeight: 630 } } as unknown as Event, photo );
    expect( component.isImageBroken( photo ) ).toBeFalse();
    component.onHeroLoad( { target: { naturalWidth: 237, naturalHeight: 48 } } as unknown as Event, url );
    expect( component.isImageBroken( url ) ).toBeTrue();
  });

  it('a web address inside a summary stays on one line (2026-11-01)', () => {
    const summary = 'AETHER Apparel is a brand that offers high-quality clothing and accessories designed for outdoor adventures and everyday wear. Their collections include insulated and non-insulated jackets, mid and base layers, and a variety of apparel for both men and women. You can explore their latest offerings and shop directly on their website at https://aetherapparel.com/. New styles arrive every season.';
    const html = component.formatRichText(summary);
    expect(html).toContain('https://aetherapparel.com/.');
    expect(html).not.toContain('<p>com/.');
  });

  it('shows one team card while the search runs, and "More results" swaps in the list', fakeAsync(() => {
    component.query = 'Chicago Bears';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: {
        type: 'sports', league: 'nfl', label: 'NFL team', id: '3', abbr: 'CHI', name: 'Chicago Bears', shortName: 'Bears',
        color: null, logoUrl: null, links: { espn: 'https://www.espn.com/nfl/team/_/name/chi', schedule: '', stats: '', tickets: '' },
      },
    });
    tick();
    harness.detectChanges();

    const card = root().querySelector('[data-cy="find-entity-card"]');
    expect(card?.textContent).toContain('Chicago Bears');
    expect(root().querySelector('.find-result-loading')).toBeNull();

    // Each section is its own request; the team section fills in on its own.
    const sections = http.match(r => r.url.endsWith('/find/entity/section'));
    expect(sections.map(req => req.request.body.section).sort()).toEqual([ 'games', 'leaders', 'news', 'summary', 'team' ]);
    sections.find(req => req.request.body.section === 'team')!.flush({ data: { record: '5-2', standing: '2nd in NFC North', division: null, tiles: [], keyFacts: [], imageUrl: null, imageAlt: '' } });
    sections.filter(req => req.request.body.section !== 'team').forEach(req => req.flush({ data: null }));
    harness.detectChanges();
    expect(card?.textContent).toContain('2nd in NFC North');

    // The buttons stay the same elements from one check to the next. Rebuilt,
    // iPhone Safari drops taps on whatever covers them (the award's Continue).
    const espn = card?.querySelector('.ec-action');
    harness.detectChanges();
    expect(espn).toBeTruthy();
    expect(card?.querySelector('.ec-action')).toBe(espn);

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('Chicago Bears'));
    tick();
    harness.detectChanges();
    drainSummarize();

    root().querySelector<HTMLButtonElement>('[data-cy="find-entity-more"]')!.click();
    harness.detectChanges();
    expect(root().querySelector('[data-cy="find-entity-card"]')).toBeNull();
    expect(root().querySelector('.find-pager')).not.toBeNull();
  }));

  it('asks for the position before a business card, and sends it with each section', fakeAsync(() => {
    component.query = "Macy's";
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'store', label: 'Department Store', id: "Macy's", name: "Macy's", logoUrl: null, website: 'https://www.macys.com/' },
    });
    tick();
    harness.detectChanges();
    // The store page is deferred (its own chunk): let it load.
    flush();
    harness.detectChanges();

    expect(navigator.geolocation.getCurrentPosition).toHaveBeenCalled();
    const card = root().querySelector('[data-cy="find-entity-card"]');
    expect(card?.textContent).toContain("Macy's");

    const sections = http.match(r => r.url.endsWith('/find/entity/section'));
    expect(sections.map(req => req.request.body.section).sort()).toEqual([ 'place', 'products', 'retail', 'reviews', 'summary' ]);
    expect(sections[0].request.body).toEqual(jasmine.objectContaining({ type: 'store', id: "Macy's", latitude: 47.6, longitude: -122.3 }));
    sections.forEach(req => req.flush({ data: null }));

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse("Macy's"));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  it('shows a 16Ahead Store shop card without asking for the position', fakeAsync(() => {
    (navigator.geolocation.getCurrentPosition as jasmine.Spy).calls.reset();
    component.query = 'TODD Office';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'shop', label: '16Ahead Store shop', id: 'todd-office', name: 'TODD Office', logoUrl: null, website: 'https://16ahead.store/todd-office' },
    });
    tick();
    harness.detectChanges();

    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
    http.expectOne(r => r.url.endsWith('/find/entity/section') && r.body.section === 'shop').flush({
      data: {
        description: 'Gear to make your day easier.', heroLine: '', category: 'Accessories', location: '', features: [], productCount: 1,
        collections: [], shipping: [], freeShippingOver: '', returns: '',
        products: [ { id: 'p1', title: 'Desk mat', price: '$13', imageUrl: null, url: 'https://16ahead.store/todd-office?product=p1', watchUrl: 'https://16ahead.store/p/todd-office/p1' } ],
        url: 'https://16ahead.store/todd-office',
      },
    });
    harness.detectChanges();
    const card = root().querySelector('[data-cy="find-entity-card"]');
    expect(card?.textContent).toContain('Desk mat');
    expect(root().querySelector<HTMLAnchorElement>('.sc-visit')?.href).toBe('https://16ahead.store/todd-office');

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('TODD Office'));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  it('shows a dictionary card for "define <word>", and a similar word defines that one', fakeAsync(() => {
    component.query = 'defint serendipity';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'word', label: 'Dictionary', id: 'serendipity', name: 'serendipity', logoUrl: null },
    });
    tick();
    harness.detectChanges();
    // The card is deferred (its own chunk): let it load.
    flush();
    harness.detectChanges();

    http.expectOne(r => r.url.endsWith('/find/entity/section') && r.body.section === 'word' && r.body.id === 'serendipity').flush({
      data: {
        word: 'serendipity', phonetic: '/ˌsɛ.ɹən.ˈdɪ.pɪ.ti/', audioUrl: null,
        meanings: [ { partOfSpeech: 'noun', definitions: [ { text: 'A combination of events which have come together by chance to make a surprisingly good or wonderful outcome.', example: '' } ], moreCount: 1, synonyms: [ 'chance' ], antonyms: [] } ],
        sourceUrl: 'https://en.wiktionary.org/wiki/serendipity', sourceName: 'Wiktionary', license: 'CC BY-SA', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0',
      },
    });
    harness.detectChanges();
    const card = root().querySelector('[data-cy="find-entity-card"]');
    expect(card?.textContent).toContain('A combination of events which have come together by chance');
    expect(card?.textContent).toContain('/ˌsɛ.ɹən.ˈdɪ.pɪ.ti/');
    expect(card?.textContent).toContain('1 more meaning as a noun');
    expect(card?.querySelector('[data-cy="find-word-listen"]')).toBeNull();
    expect(root().textContent).toContain('Definitions from Wiktionary');

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('defint serendipity'));
    tick();
    harness.detectChanges();
    drainSummarize();

    card!.querySelector<HTMLButtonElement>('.wc-related__word')!.click();
    tick();
    harness.detectChanges();
    expect(component.query).toBe('define chance');
    for (const pending of http.match(r => r.url.endsWith('/find/entity'))) pending.flush({ entity: null });
    http.expectOne(r => r.url.endsWith('/find/search') && r.body.query === 'define chance').flush(makeEntityResponse('define chance'));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  it('shows a country card with its local time, and "Convert USD to JPY" runs that search', fakeAsync(() => {
    (navigator.geolocation.getCurrentPosition as jasmine.Spy).calls.reset();
    component.query = 'japan';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'country', label: 'Country', id: 'Q17', name: 'Japan', logoUrl: null },
    });
    tick();
    harness.detectChanges();

    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
    const sections = http.match(r => r.url.endsWith('/find/entity/section'));
    expect(sections.map(req => req.request.body.section).sort()).toEqual([ 'local', 'news', 'region', 'summary', 'todo' ]);
    expect(sections[0].request.body).toEqual(jasmine.objectContaining({ type: 'country', id: 'Q17' }));
    sections.find(req => req.request.body.section === 'region')!.flush({
      data: {
        tags: [ { text: 'Country', tone: 'green' }, { text: 'Asia', tone: 'blue' } ],
        meta: [ { label: 'Capital', value: 'Tokyo' }, { label: 'Population', value: '123.8M' } ],
        thumbUrl: null, imageUrl: null, imageAlt: 'Map of Japan',
        tiles: [ { label: 'Currency', value: 'Yen', sub: '1 USD = 157.3 JPY' } ],
        lists: [ { title: 'Largest cities', rows: [ { name: 'Tokyo', value: '14.3M', sub: '' } ] } ],
        currency: { code: 'JPY', rate: 157.25 },
        advisory: { level: 1, text: 'Exercise Normal Precautions', url: 'https://travel.state.gov/japan' },
        links: { wikipedia: 'https://en.wikipedia.org/wiki/Japan', website: '', map: 'https://www.google.com/maps/search/?api=1&query=Japan' },
      },
    });
    sections.find(req => req.request.body.section === 'local')!.flush({
      data: { place: 'Tokyo', timeZone: 'Asia/Tokyo', weather: { temperature: 18, unit: 'C', condition: 'Clear', high: 20, low: 12 } },
    });
    sections.filter(req => ![ 'region', 'local' ].includes(req.request.body.section)).forEach(req => req.flush({ data: null }));
    harness.detectChanges();

    const card = root().querySelector('[data-cy="find-entity-card"]');
    expect(card?.textContent).toContain('Japan');
    expect(card?.textContent).toContain('Tokyo');
    expect(card?.querySelector('[data-cy="find-region-local"]')?.textContent).toContain('Clear');

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('japan'));
    tick();
    harness.detectChanges();
    drainSummarize();

    card!.querySelector<HTMLAnchorElement>('[data-cy="find-region-convert"]')!.click();
    tick();
    harness.detectChanges();
    expect(component.query).toBe('1 USD to JPY');
    for (const pending of http.match(r => r.url.endsWith('/find/entity'))) pending.flush({ entity: null });
    http.expectOne(r => r.url.endsWith('/find/search') && r.body.query === '1 USD to JPY').flush(makeEntityResponse('1 USD to JPY'));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  it('shows a movie card with only the scores OMDb returned, and Get tickets while it is in theaters', fakeAsync(() => {
    component.query = 'the long field movie';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'movie', label: 'Movie', id: 'tt0000001.Q1', name: 'The Long Field', logoUrl: null },
    });
    tick();
    harness.detectChanges();

    const sections = http.match(r => r.url.endsWith('/find/entity/section'));
    expect(sections.map(req => req.request.body.section).sort()).toEqual([ 'facts', 'summary', 'title' ]);
    sections.find(req => req.request.body.section === 'title')!.flush({
      data: {
        posterUrl: null, tags: [ { text: 'Movie', tone: 'violet' }, { text: 'In theaters', tone: 'pink' } ], meta: [ 'PG-13', '2h 14m' ],
        scores: [ { source: 'imdb', label: 'IMDb', value: '7.9', scale: '/10' }, { source: 'rt', label: 'Rotten Tomatoes', value: '91%', scale: '' } ],
        scoresVia: 'Ratings via OMDb (IMDb, Rotten Tomatoes)', plot: '', awards: '', tiles: [ { label: 'US gross', value: '$85.3M', sub: 'Via OMDb' } ],
        status: 'theaters', released: '2026-10-17', cast: [ { name: 'Daniel Reyes', value: '', sub: '' } ], crew: [],
        links: { imdb: 'https://www.imdb.com/title/tt0000001/', trailer: 'https://www.youtube.com/results?search_query=x', tickets: 'https://www.fandango.com/search?q=The%20Long%20Field', watch: 'https://www.justwatch.com/us/search?q=x' },
      },
    });
    sections.filter(req => req.request.body.section !== 'title').forEach(req => req.flush({ data: null }));
    harness.detectChanges();

    const card = root().querySelector('[data-cy="find-entity-card"]');
    expect(card?.querySelectorAll('[data-cy="find-media-scores"] .mc-score').length).toBe(2);
    expect(card?.textContent).toContain('Ratings via OMDb (IMDb, Rotten Tomatoes)');
    expect(card?.querySelector('[data-cy="find-media-panel"]')?.textContent).toContain('In theaters now');
    const primary = card?.querySelector<HTMLAnchorElement>('.ec-action--primary');
    expect(primary?.textContent).toContain('Get tickets');
    expect(primary?.href).toContain('fandango.com');

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('the long field movie'));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  it('shows a song card with a preview and a Lyrics link, never the lyrics', fakeAsync(() => {
    component.query = 'anti-hero lyrics';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'song', label: 'Song', id: 'Q114721508', name: 'Anti-Hero', logoUrl: null },
    });
    tick();
    harness.detectChanges();

    const sections = http.match(r => r.url.endsWith('/find/entity/section'));
    expect(sections.map(req => req.request.body.section).sort()).toEqual([ 'apple', 'facts', 'summary' ]);
    sections.find(req => req.request.body.section === 'facts')!.flush({
      data: {
        artist: 'Taylor Swift', album: 'Midnights', released: '2022-10-21', imageUrl: null,
        tiles: [ { label: 'Released', value: 'Oct 21, 2022', sub: '' }, { label: 'Genre', value: 'Pop rock', sub: '' } ],
        credits: [ { name: 'Jack Antonoff', value: 'Producer', sub: '' } ], members: [], reviews: [],
        links: { spotify: 'https://open.spotify.com/track/02Zk', youtube: '', genius: 'https://genius.com/Taylor-swift-anti-hero-lyrics', website: '', wikipedia: '' },
      },
    });
    sections.find(req => req.request.body.section === 'apple')!.flush({
      data: { artworkUrl: null, album: 'Midnights', track: { number: 3, name: 'Anti-Hero', length: '3:21', previewUrl: 'https://audio.example/anti-hero.m4a', url: 'https://music.apple.com/x' }, links: { apple: 'https://music.apple.com/x' } },
    });
    sections.find(req => req.request.body.section === 'summary')!.flush({ data: null });
    harness.detectChanges();

    const card = root().querySelector('[data-cy="find-entity-card"]');
    expect(card?.textContent).toContain('Taylor Swift');
    expect(card?.querySelector<HTMLAudioElement>('[data-cy="find-music-panel"] audio')?.getAttribute('src')).toBe('https://audio.example/anti-hero.m4a');
    expect(card?.querySelector<HTMLAnchorElement>('[data-cy="find-music-lyrics"]')?.href).toBe('https://genius.com/Taylor-swift-anti-hero-lyrics');
    expect(card?.querySelector<HTMLAnchorElement>('.ec-actions .ec-action--primary')?.textContent).toContain('Lyrics');

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('anti-hero lyrics'));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  it('shows a Taliferro Music artist: only where they are to listen, and Taliferro Music Radio', fakeAsync(() => {
    component.query = 'calima shatiday';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'artist', label: 'Artist', id: 'tm.calima-shatiday', name: 'Calima Shatiday', logoUrl: null },
    });
    tick();
    harness.detectChanges();

    const sections = http.match(r => r.url.endsWith('/find/entity/section'));
    sections.find(req => req.request.body.section === 'facts')!.flush({
      data: {
        artist: '', album: '', released: null, imageUrl: null,
        tiles: [ { label: 'Genre', value: 'Downtempo, Chillout', sub: '' }, { label: 'Label', value: 'Taliferro Music', sub: '' } ],
        credits: [], members: [], reviews: [],
        links: { spotify: '', youtube: '', genius: '', website: 'https://calimashatiday.bandcamp.com', wikipedia: '', bandcamp: 'https://calimashatiday.bandcamp.com', radio: 'https://music.taliferro.com' },
        appleId: '307747843',
      },
    });
    sections.find(req => req.request.body.section === 'apple')!.flush({ data: null });
    sections.find(req => req.request.body.section === 'summary')!.flush({ data: null });
    harness.detectChanges();

    // Not on Spotify here: no Spotify search, no YouTube search.
    const listen = Array.from(root().querySelectorAll<HTMLAnchorElement>('[data-cy="find-entity-card"] .mu-listen a'));
    expect(listen.map(action => action.href)).toEqual([ 'https://music.apple.com/us/artist/307747843', 'https://calimashatiday.bandcamp.com/' ]);
    const actions = Array.from(root().querySelectorAll<HTMLAnchorElement>('[data-cy="find-entity-card"] .ec-actions a'));
    expect(actions.map(action => action.href)).toEqual([ 'https://music.taliferro.com/' ]);
    expect(actions[0].textContent).toContain('Taliferro Music Radio');
    expect(root().textContent).toContain('A Taliferro Music artist');

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('calima shatiday'));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  it('shows our company card: a video to play in place, and Call / Email / Directions', fakeAsync(() => {
    component.query = 'taliferro tech phone number';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'company', label: 'Software company', id: 'taliferro-tech', name: 'Taliferro Tech', logoUrl: '/assets/find/products/taliferro.png', firstParty: true },
    });
    tick();
    harness.detectChanges();
    // The card is deferred (its own chunk): let it load.
    flush();
    harness.detectChanges();

    const sections = http.match(r => r.url.endsWith('/find/entity/section'));
    expect(sections.map(req => req.request.body.section).sort()).toEqual([ 'overview', 'summary' ]);
    sections.find(req => req.request.body.section === 'overview')!.flush({
      data: {
        context: 'Software company',
        tags: [ { text: 'Software company', tone: 'cyan' } ],
        meta: [ { value: 'Software that does the work.', strong: true }, { value: 'Founded 2022' } ],
        videos: [
          { url: 'https://16ahead.com/media/16ahead-story.mp4', poster: 'https://16ahead.com/media/16ahead-story-poster.jpg', title: 'The 16Ahead story', sub: 'A morning with 16Ahead', duration: '1:00' },
          { url: 'https://16ahead.com/media/overnight-answer.mp4', title: 'An answer, overnight', sub: '16Ahead', duration: '1:00' },
        ],
        panel: {
          kind: 'contact', label: 'Contact', title: 'Book a consultation', text: '',
          contacts: [
            { kind: 'call', label: 'Call', value: '(425) 790-9986', url: 'tel:+14257909986' },
            { kind: 'email', label: 'Email', value: 'info@taliferro.tech', url: 'mailto:info@taliferro.tech?subject=Consultation' },
            { kind: 'directions', label: 'Directions', value: '400 Broad St, Seattle', url: 'https://www.google.com/maps/search/?api=1&query=x' },
          ],
        },
        tiles: [ { label: 'Founded', value: '2022', sub: 'Seattle, WA' } ],
        groups: [], more: [ { title: 'Why it exists', text: 'Because.' } ],
        actions: [ { kind: 'email', label: 'Book a consultation', shortLabel: 'Book', url: 'mailto:info@taliferro.tech?subject=Consultation' } ],
        footer: 'taliferro.tech · first-party listing',
      },
    });
    sections.find(req => req.request.body.section === 'summary')!.flush({ data: { text: 'Taliferro Tech is a Seattle software company.', sources: [ 'taliferro.tech' ] } });
    harness.detectChanges();

    const card = root().querySelector('[data-cy="find-entity-card"]')!;
    const panel = card.querySelector('[data-cy="find-first-party-panel"]')!;
    expect(Array.from(panel.querySelectorAll<HTMLAnchorElement>('a')).map(link => link.getAttribute('href'))).toEqual([
      'tel:+14257909986', 'mailto:info@taliferro.tech?subject=Consultation', 'https://www.google.com/maps/search/?api=1&query=x',
    ]);
    // tel: and mailto: stay in the page; only web links open a tab.
    expect(panel.querySelector('a')!.getAttribute('target')).toBeNull();

    const video = card.querySelector('[data-cy="find-video"]')!;
    expect(video.querySelector('video')).toBeNull();
    video.querySelector<HTMLButtonElement>('.vp-play')!.click();
    harness.detectChanges();
    expect(video.querySelector('video')?.getAttribute('src')).toBe('https://16ahead.com/media/16ahead-story.mp4');

    // Picking another clip plays it, and its row says Playing.
    const rows = card.querySelectorAll<HTMLButtonElement>('.vp-row');
    rows[1].click();
    harness.detectChanges();
    expect(video.querySelector('video')?.getAttribute('src')).toBe('https://16ahead.com/media/overnight-answer.mp4');
    expect(rows[1].textContent).toContain('Playing');

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('taliferro tech phone number'));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  it('shows "Video coming soon" and no play button for a product with no video yet', fakeAsync(() => {
    component.query = 'lead vault';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'product', label: 'Software · 16Ahead', id: 'lead-vault', name: 'Lead Vault', logoUrl: null, firstParty: true },
    });
    tick();
    harness.detectChanges();
    // The card is deferred (its own chunk): let it load.
    flush();
    harness.detectChanges();
    const sections = http.match(r => r.url.endsWith('/find/entity/section'));
    sections.find(req => req.request.body.section === 'overview')!.flush({
      data: {
        context: 'Software · 16Ahead', tags: [], meta: [], videos: [],
        panel: { kind: 'steps', label: 'How it works', steps: [ 'Search.', 'Pick.', 'Talk.' ] },
        tiles: [], actions: [ { kind: 'open', label: 'Open Lead Vault', shortLabel: 'Open', url: 'https://lead-vault.16ahead.com' } ], footer: '',
      },
    });
    sections.find(req => req.request.body.section === 'summary')!.flush({ data: null });
    harness.detectChanges();

    const card = root().querySelector('[data-cy="find-entity-card"]')!;
    expect(card.querySelector('[data-cy="find-video"]')?.textContent).toContain('Video coming soon');
    expect(card.querySelector('.vp-play')).toBeNull();
    expect(card.querySelectorAll('.fp-step').length).toBe(3);

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('lead vault'));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  it('a pill that names what the thing is ("madrona" + "venture capital") brings the company card; other cards stay away', fakeAsync(() => {
    runSearch('madrona', makeEntityResponse('madrona', { results: [ makeResult({ pills: [ 'venture capital', 'hotel' ] }) ] }));
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({ entity: null });
    tick();

    component.onPillClick('venture capital');
    tick();
    const ask = http.expectOne(r => r.url.endsWith('/find/entity'));
    expect(ask.request.body.query).toBe('madrona venture capital');
    ask.flush({ entity: { type: 'corporation', label: 'Venture capital firm', id: 'site:madrona.com', name: 'Madrona', logoUrl: null } });
    tick();
    expect(component.entity?.name).toBe('Madrona');
    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('madrona'));
    tick();
    drainSummarize();

    component.onPillClick('hotel');
    tick();
    const hotel = http.expectOne(r => r.url.endsWith('/find/entity'));
    expect(hotel.request.body.query).toBe('madrona hotel');
    hotel.flush({ entity: { type: 'restaurant', label: 'Hotel', id: 'ChIJ1', name: 'Madrona Hotel', logoUrl: null } });
    tick();
    expect(component.entity).toBeNull();
    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('madrona'));
    tick();
    drainSummarize();
    flush();
  }));

  it('shows another company: market cap first, next earnings over its contacts, its videos, products and leaders', fakeAsync(() => {
    component.query = 'apple';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'corporation', label: 'Technology company', id: 'Q312', name: 'Apple', logoUrl: null },
    });
    tick();
    harness.detectChanges();
    // The card is deferred (its own chunk): let it load.
    flush();
    harness.detectChanges();

    const sections = http.match(r => r.url.endsWith('/find/entity/section'));
    expect(sections.map(req => req.request.body.section).sort()).toEqual([ 'market', 'news', 'overview', 'summary', 'videos' ]);
    sections.find(req => req.request.body.section === 'overview')!.flush({
      data: {
        context: 'Technology company',
        tags: [ { text: 'Technology company', tone: 'cyan' }, { text: 'NASDAQ: AAPL', tone: 'blue' } ],
        meta: [ { value: 'CEO John Ternus', strong: true }, { value: 'Cupertino, CA' }, { value: 'Founded 1976' } ],
        videos: [],
        panel: {
          kind: 'contact', label: 'Contact',
          contacts: [
            { kind: 'call', label: 'Call HQ', value: '(408) 996-1010', url: 'tel:+14089961010' },
            { kind: 'website', label: 'Website', value: 'apple.com', url: 'https://apple.com' },
          ],
        },
        tiles: [ { label: 'CEO', value: 'John Ternus', sub: 'Since Sep 2026' } ],
        chips: { title: 'Products', items: [ 'iPhone', 'Mac' ] },
        lists: [ { title: 'Leadership', rows: [ { name: 'John Ternus', value: 'CEO since Sep 2026' } ] } ],
        more: [], actions: [ { kind: 'site', label: 'apple.com', shortLabel: 'Website', url: 'https://apple.com' } ], footer: 'Wikidata, SEC',
      },
    });
    sections.find(req => req.request.body.section === 'summary')!.flush({ data: null });
    harness.detectChanges();
    const card = root().querySelector('[data-cy="find-entity-card"]')!;
    // Videos still loading: a placeholder, not "Video coming soon".
    expect(card.querySelector('[data-cy="find-video"]')).toBeNull();
    expect(card.querySelector('.fp-video-skel')).not.toBeNull();

    sections.find(req => req.request.body.section === 'market')!.flush({
      data: {
        tile: { label: 'Market cap', value: '≈ $5.03T', sub: 'NASDAQ: AAPL' },
        next: { label: 'Next up', title: 'Earnings report', text: 'Expected Mon, Nov 2', date: '2026-11-02' },
        sources: [ 'Yahoo Finance' ],
      },
    });
    sections.find(req => req.request.body.section === 'videos')!.flush({
      data: { videos: [ { url: 'https://www.youtube.com/watch?v=x5h1JykMcFU', title: 'Introducing the new iPad mini', sub: 'YouTube · Apple', duration: '1:21' } ] },
    });
    harness.detectChanges();

    expect(Array.from(card.querySelectorAll('.ec-tile__label')).map(label => label.textContent?.trim())).toEqual([ 'Market cap', 'CEO' ]);
    const panel = card.querySelector('[data-cy="find-first-party-panel"]')!;
    expect(panel.textContent).toContain('Earnings report');
    expect(Array.from(panel.querySelectorAll<HTMLAnchorElement>('a')).map(link => link.getAttribute('href'))).toEqual([ 'tel:+14089961010', 'https://apple.com' ]);
    expect(Array.from(card.querySelectorAll('.fp-chip')).map(chip => chip.textContent?.trim())).toEqual([ 'iPhone', 'Mac' ]);
    expect(card.textContent).toContain('CEO since Sep 2026');

    // A YouTube video plays in its embed, in the card.
    const video = card.querySelector('[data-cy="find-video"]')!;
    video.querySelector<HTMLButtonElement>('.vp-play')!.click();
    harness.detectChanges();
    expect(video.querySelector('iframe')?.getAttribute('src')).toContain('https://www.youtube.com/embed/x5h1JykMcFU');

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('apple'));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  it('shows a product to buy: store prices with the lowest marked, reviewers\' scores and review videos', fakeAsync(() => {
    component.query = 'dell xps 14';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'item', label: 'Laptop', id: 'dell xps 14', name: 'Dell XPS 14', logoUrl: null },
    });
    tick();
    harness.detectChanges();
    // The card is deferred (its own chunk): let it load.
    flush();
    harness.detectChanges();

    const sections = http.match(r => r.url.endsWith('/find/entity/section'));
    // No market section: that's for companies.
    expect(sections.map(req => req.request.body.section).sort()).toEqual([ 'overview', 'summary', 'videos' ]);
    sections.find(req => req.request.body.section === 'overview')!.flush({
      data: {
        context: 'Laptop',
        tags: [ { text: 'Laptop', tone: 'cyan' }, { text: 'Listed at 2 stores', tone: 'green' } ],
        meta: [ { value: 'From $1,899.99', strong: true }, { value: 'by Dell' } ],
        videos: [],
        panel: {
          kind: 'prices', label: 'Prices at stores', text: 'As the store pages last showed them; check the store for today\'s price.',
          prices: [
            { store: 'Best Buy', name: 'Dell - XPS 14 OLED Laptop', price: '$1,899.99', url: 'https://www.bestbuy.com/xps', lowest: true },
            { store: 'Dell', name: 'XPS 14 Laptop', price: '$1,989.99', url: 'https://www.dell.com/xps', lowest: false },
          ],
        },
        tiles: [ { label: 'Lowest price', value: '$1,899.99', sub: 'at Best Buy' }, { label: 'Critics', value: '8.0/10', sub: '8 reviews' } ],
        chips: null,
        lists: [ { title: 'What reviewers say', rows: [
          { name: 'PCMag', value: '4/5', sub: 'Dell’s revived XPS 14 dazzles.', url: 'https://www.pcmag.com/r', tone: 'strong' },
          { name: 'The Verge', value: '7/10', sub: 'More expensive than ever.', url: 'https://www.theverge.com/r', tone: 'mixed' },
        ] } ],
        more: [],
        actions: [ { kind: 'buy', label: 'Buy at Best Buy · $1,899.99', shortLabel: 'Buy', url: 'https://www.bestbuy.com/xps' } ],
        footer: '',
      },
    });
    sections.find(req => req.request.body.section === 'summary')!.flush({ data: null });
    sections.find(req => req.request.body.section === 'videos')!.flush({
      data: { videos: [ { url: 'https://www.youtube.com/watch?v=x5h1JykMcFU', title: 'Dell XPS 14 review', sub: 'YouTube · Crimson Tech', duration: '17:52' } ] },
    });
    harness.detectChanges();

    const card = root().querySelector('[data-cy="find-entity-card"]')!;
    const prices = Array.from(card.querySelectorAll<HTMLAnchorElement>('[data-cy="find-store-price"]'));
    expect(prices.map(link => link.getAttribute('href'))).toEqual([ 'https://www.bestbuy.com/xps', 'https://www.dell.com/xps' ]);
    expect(prices[0].textContent).toContain('Lowest');
    expect(prices[1].textContent).not.toContain('Lowest');
    expect(card.querySelector('[data-cy="find-first-party-panel"]')?.textContent).toContain('check the store for today');
    expect(card.querySelector('.fp-tone--strong')?.textContent?.trim()).toBe('4/5');
    expect(card.querySelector('.fp-tone--mixed')?.textContent?.trim()).toBe('7/10');
    expect(card.querySelector('[data-cy="find-video"]')).not.toBeNull();
    expect(card.querySelector('.ec-action--primary')?.getAttribute('href')).toBe('https://www.bestbuy.com/xps');

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('dell xps 14'));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  it('leaves the player off another company\'s card when it has no videos', fakeAsync(() => {
    component.query = 'caterpillar';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/entity')).flush({
      entity: { type: 'corporation', label: 'Machinery and engines company', id: 'Q459965', name: 'Caterpillar', logoUrl: null },
    });
    tick();
    harness.detectChanges();
    flush();
    harness.detectChanges();
    const sections = http.match(r => r.url.endsWith('/find/entity/section'));
    sections.find(req => req.request.body.section === 'overview')!.flush({
      data: { context: 'Machinery and engines company', tags: [], meta: [], videos: [], panel: { kind: 'contact', label: 'Contact', contacts: [] }, tiles: [], actions: [], footer: '' },
    });
    sections.find(req => req.request.body.section === 'summary')!.flush({ data: null });
    sections.find(req => req.request.body.section === 'market')!.flush({ data: null });
    sections.find(req => req.request.body.section === 'videos')!.flush({ data: { videos: [] } });
    harness.detectChanges();

    const card = root().querySelector('[data-cy="find-entity-card"]')!;
    expect(card.querySelector('[data-cy="find-video"]')).toBeNull();
    expect(card.querySelector('.fp-video-skel')).toBeNull();
    expect(card.querySelector('[data-cy="find-first-party-panel"]')?.textContent).toContain('Contact');

    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeEntityResponse('caterpillar'));
    tick();
    harness.detectChanges();
    drainSummarize();
  }));

  // --- 1. The "Find" search button ---

  it('submits the typed query, runs a search, and saves it to history', fakeAsync(() => {
    runSearch('sushi in seattle', makeEntityResponse('sushi in seattle'));

    expect(component.activeView).toBe('result');
    expect(component.currentCard?.title).toBe('Example Result');
    expect(JSON.parse(localStorage.getItem('find-history') || '[]')).toContain('sushi in seattle');
  }));

  it('links the main result title and source to the result url', fakeAsync(() => {
    runSearch('new era detroit', makeEntityResponse('new era detroit'));

    const title = root().querySelector<HTMLAnchorElement>('.find-card-title a');
    const source = root().querySelector<HTMLAnchorElement>('a.find-card-source');
    expect(title?.getAttribute('href')).toBe('https://example.com/result');
    expect(title?.textContent?.trim()).toBe('Example Result');
    expect(source?.getAttribute('href')).toBe('https://example.com/result');
  }));

  it('opens a forwarded q query directly in the result view', fakeAsync(async () => {
    await harness.navigateByUrl('/?q=weather', FindHomeComponent);
    harness.detectChanges();

    expect(component.isForwardedQuery).toBeTrue();
    expect(component.activeView).toBe('result');
    expect(root().querySelector('[data-cy="find-search-shell"]')).toBeNull();
    expect(root().querySelector('[data-cy="find-result-shell"]')).toBeTruthy();

    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    req.flush(makeWeatherResponse('weather'));
    tick();
    harness.detectChanges();

    expect(root().querySelector('[data-cy="find-search-shell"]')).toBeNull();
    expect(root().querySelector('.find-weather-card')).toBeTruthy();
  }));

  // --- 2-6. The five quick-action chips ---

  it('runs a News search from the News quick action', fakeAsync(() => {
    byLabel('Search News').click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.query).toBe("Today's News");
    req.flush(makeEntityResponse("Today's News"));
    tick();
    drainSummarize();
  }));

  it('requests geolocation and forwards coordinates for the Weather quick action', fakeAsync(() => {
    byLabel('Search Weather').click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.query).toBe('weather');
    expect(req.request.body.latitude).toBe(47.6);
    expect(req.request.body.longitude).toBe(-122.3);
    req.flush(makeWeatherResponse('weather'));
    tick();
    harness.detectChanges();

    expect(component.isWeatherMode).toBeTrue();
  }));

  it('runs a sports search from the Sports quick action', fakeAsync(() => {
    byLabel('Search Sports').click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.query).toBe('sports news');
    req.flush(makeEntityResponse('sports news'));
    tick();
    drainSummarize();
  }));

  it('runs a currency search and renders the conversion card from the Conversion quick action', fakeAsync(() => {
    byLabel('Search Conversion').click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.query).toBe('100 USD to EUR');
    req.flush(makeConversionResponse('100 USD to EUR'));
    tick();
    harness.detectChanges();

    expect(component.isConversionMode).toBeTrue();
    expect(component.conversionOutputAmount).toBe(92);
  }));

  it('swaps currencies and switches to a third currency using the backend rate table', fakeAsync(() => {
    const response = makeConversionResponse('1000 usd to yen');
    response.conversion = {
      category: 'currency', inputAmount: 1000, inputUnit: 'USD', outputAmount: 158250, outputUnit: 'JPY',
      rate: 158.25, rates: { USD: 1, JPY: 158.25, EUR: 0.89 }, source: 'test-provider',
    };
    runSearch('1000 usd to yen', response);

    component.swapConversion();
    expect(component.conversionInputUnit).toBe('JPY');
    expect(component.conversionRate!).toBeCloseTo(1 / 158.25, 8);
    expect(component.conversionOutputAmount!).toBeCloseTo(6.319, 3);

    component.conversionOutputUnit = 'EUR';
    component.onConversionUnitChange();
    expect(component.conversionRate!).toBeCloseTo(0.89 / 158.25, 8);
  }));

  it('tells the backend its time zone and which answer types it can show', fakeAsync(() => {
    component.query = 'days until christmas';
    harness.detectChanges();
    submitButton().click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.features).toEqual(['instant', 'units']);
    expect(typeof req.request.body.timeZone).toBe('string');
    req.flush(makeEntityResponse('days until christmas'));
    tick();
    drainSummarize();
  }));

  it('shows an instant answer as a single result with a copy action', fakeAsync(() => {
    runSearch('20% tip on $84 for 3', {
      success: true, query: '20% tip on $84 for 3', normalizedQuery: '20% tip on $84 for 3', queryType: 'instant',
      results: [], selectedIndex: 0,
      instant: { kind: 'tip', label: 'Tip and split', value: '$33.60 each', title: '$84.00 + 20% tip, split 3 ways', detail: 'Tip $16.80 · Total $100.80' },
    });
    harness.detectChanges();

    expect(component.isInstantMode).toBeTrue();
    expect(root().querySelector('.find-instant__value')?.textContent?.trim()).toBe('$33.60 each');
    expect(root().querySelector('.find-instant__detail')?.textContent?.trim()).toBe('Tip $16.80 · Total $100.80');
    expect(component.currentActions.map(action => action.copyText)).toEqual(['$84.00 + 20% tip, split 3 ways: $33.60 each']);
    expect(component.isSingleResultMode).toBeTrue();
  }));

  it('uses the backend unit list for menus and conversions', fakeAsync(() => {
    runSearch('60 mph in km/h', {
      success: true, query: '60 mph in km/h', normalizedQuery: '60 mph in km/h', queryType: 'conversion', results: [], selectedIndex: 0,
      conversion: {
        category: 'speed', inputAmount: 60, inputUnit: 'mph', outputAmount: 96.56064, outputUnit: 'kph', source: 'Find',
        unitOptions: [
          { value: 'mps', label: 'Meters per second (m/s)', factor: 1 },
          { value: 'kph', label: 'Kilometers per hour (km/h)', factor: 1000 / 3600 },
          { value: 'mph', label: 'Miles per hour (mph)', factor: 0.44704 },
          { value: 'knot', label: 'Knots (kn)', factor: 1852 / 3600 },
        ],
      },
    });

    expect(component.conversionUnitOptions.length).toBe(4);
    expect(component.conversionUnitShort('kph')).toBe('km/h');
    component.conversionOutputUnit = 'knot';
    component.onConversionUnitChange();
    expect(component.conversionOutputAmount!).toBeCloseTo(52.14, 2);
  }));

  it('converts Kelvin', fakeAsync(() => {
    runSearch('300 kelvin to fahrenheit', {
      success: true, query: '300 kelvin to fahrenheit', normalizedQuery: '300 kelvin to fahrenheit', queryType: 'conversion', results: [], selectedIndex: 0,
      conversion: {
        category: 'temperature', inputAmount: 300, inputUnit: 'K', outputAmount: 80.33, outputUnit: 'F', source: 'Find',
        unitOptions: [ { value: 'F', label: 'Fahrenheit (°F)' }, { value: 'C', label: 'Celsius (°C)' }, { value: 'K', label: 'Kelvin (K)' } ],
      },
    });
    component.conversionOutputUnit = 'C';
    component.onConversionUnitChange();
    expect(component.conversionOutputAmount!).toBeCloseTo(26.85, 2);
    expect(component.conversionUnitShort('K')).toBe('K');
  }));

  it('sends the position only on "near me" searches until Use my location is on', fakeAsync(() => {
    component.query = 'bonhomie seattle';
    harness.detectChanges();
    submitButton().click();
    tick();
    let req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.latitude).toBeUndefined();
    req.flush(makeEntityResponse('bonhomie seattle'));
    tick();
    drainSummarize();

    component.setUseLocationEverywhere(true);
    tick();
    expect(component.useLocationEverywhere).toBeTrue();
    expect(localStorage.getItem('find.useLocation')).toBe('on');

    component.resetToSearch();
    harness.detectChanges();
    component.query = 'bonhomie coffee';
    harness.detectChanges();
    submitButton().click();
    tick();
    req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.latitude).toBe(47.6);
    expect(req.request.body.longitude).toBe(-122.3);
    req.flush(makeEntityResponse('bonhomie coffee'));
    tick();
    drainSummarize();

    component.setUseLocationEverywhere(false);
    tick();
    expect(localStorage.getItem('find.useLocation')).toBeNull();
  }));

  it('leaves Use my location off and explains when the browser blocks it', fakeAsync(() => {
    (navigator.geolocation.getCurrentPosition as jasmine.Spy).and.callFake((_: PositionCallback, error?: PositionErrorCallback | null) => {
      error?.({ code: 1, message: 'denied' } as GeolocationPositionError);
    });
    component.setUseLocationEverywhere(true);
    tick();
    expect(component.useLocationEverywhere).toBeFalse();
    expect(component.locationSettingNote).toContain('blocked');
  }));

  it('re-runs a nearby search for places open now, and back', fakeAsync(() => {
    runSearch('coffee near me', makeLocalResponse('coffee near me'));
    drainSummarize();
    harness.detectChanges();

    const button = root().querySelector('.find-open-now') as HTMLButtonElement;
    expect(button.getAttribute('aria-pressed')).toBe('false');
    button.click();
    tick();
    let req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.query).toBe('coffee near me open now');
    req.flush(makeLocalResponse('coffee near me open now'));
    tick();
    drainSummarize();
    harness.detectChanges();

    expect(component.isOpenNowSearch).toBeTrue();
    component.toggleOpenNow();
    tick();
    req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.query).toBe('coffee near me');
    req.flush(makeLocalResponse('coffee near me'));
    tick();
    drainSummarize();
  }));

  it('requests geolocation and returns local results from the Restaurants quick action', fakeAsync(() => {
    byLabel('Search Restaurants').click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.query).toBe('restaurants near me');
    expect(req.request.body.latitude).toBe(47.6);
    expect(req.request.body.longitude).toBe(-122.3);
    req.flush(makeLocalResponse('restaurants near me'));
    tick();
    harness.detectChanges();
    drainSummarize();

    expect(component.isLocalMode).toBeTrue();
  }));

  it('opens TODD Market from the Shop quick action instead of searching', fakeAsync(() => {
    // Shop replaced the disabled "Events, coming soon" tile.
    const open = spyOn(component, 'openExternal');
    component.onQuickActionClick(component.quickActions.find(a => a.label === 'Shop')!);
    tick();
    expect(open).toHaveBeenCalledWith('https://16ahead.store');
    http.expectNone(r => r.url.endsWith('/find/search'));
    expect(component.query).toBe('');
  }));

  // --- 7-11. The five bottom tab-bar buttons ---

  it('opens all results from the All tab', fakeAsync(() => {
    runSearch('coffee', makeEntityResponse('coffee', {
      results: [makeResult({ title: 'Result A' }), makeResult({ title: 'Result B', rank: 2 })],
    }));

    byLabel('All results').click();
    harness.detectChanges();

    expect(component.activeView).toBe('booklet');
    expect(root().querySelectorAll('.find-grid-card').length).toBe(2);
  }));

  it('shows each place\'s distance in All results', fakeAsync(() => {
    runSearch('qfc near me', {
      ...makeLocalResponse('qfc near me'),
      results: [
        makeResult({ title: 'QFC', address: '2500 SW Barton St', pills: ['Grocery store', '★ 4.0 (1300)', '0.5 mi'] }),
        makeResult({ title: 'QFC', rank: 2, address: 'Junction', pills: ['Grocery store', '3.2 mi'] }),
      ],
    });

    byLabel('All results').click();
    harness.detectChanges();

    const distances = Array.from(root().querySelectorAll('.find-grid-card__distance')).map(el => el.textContent?.trim());
    expect(distances).toEqual(['0.5 mi', '3.2 mi']);
  }));

  it('says why this result was picked', fakeAsync(() => {
    runSearch('bonhomie seattle', makeEntityResponse('bonhomie seattle', {
      results: [makeResult({ title: 'Bonhomie Coffee Bar', reasons: ['Verified business', '2 locations', 'Top pick of 8'] })],
    }));
    drainSummarize();
    harness.detectChanges();

    expect(root().querySelector('.find-reasons')?.textContent?.trim()).toBe('Verified business · 2 locations · Top pick of 8');
  }));

  function askFollowup(question: string): void {
    const input = root().querySelector('.find-followup__form input') as HTMLInputElement;
    input.value = question;
    input.dispatchEvent(new Event('input'));
    harness.detectChanges();
    (root().querySelector('.find-followup__form button') as HTMLButtonElement).click();
    tick();
  }

  it('answers a follow-up from the result\'s own sources, with a way back', fakeAsync(() => {
    runSearch('bonhomie seattle', makeEntityResponse('bonhomie seattle', {
      results: [makeResult({ title: 'Bonhomie Coffee Bar', url: 'https://www.bonhomiecoffee.co/' })],
    }));
    drainSummarize();
    harness.detectChanges();

    askFollowup('open sunday?');
    const req = http.expectOne(r => r.url.endsWith('/find/followup'));
    expect(req.request.body).toEqual(jasmine.objectContaining({ query: 'bonhomie seattle', followup: 'open sunday?', url: 'https://www.bonhomiecoffee.co/', title: 'Bonhomie Coffee Bar' }));
    req.flush({ success: true, mode: 'answer', answered: true, answer: 'It opens at 8am on Sunday.', sources: [{ title: 'Bonhomie', url: 'https://www.bonhomiecoffee.co/', displayUrl: 'bonhomiecoffee.co' }], searchQuery: 'bonhomie sunday hours' });
    tick();
    harness.detectChanges();

    expect(root().querySelector('.find-followup__question')?.textContent?.trim()).toBe('open sunday?');
    expect(root().querySelector('.find-followup__text')?.textContent?.trim()).toBe('It opens at 8am on Sunday.');
    expect(root().querySelector('.find-followup__sources a')?.textContent?.trim()).toBe('bonhomiecoffee.co');

    (root().querySelector('.find-followup__back') as HTMLButtonElement).click();
    harness.detectChanges();
    expect(root().querySelector('.find-followup__answer')).toBeNull();
  }));

  it('says when the sources don\'t cover a follow-up and offers that search', fakeAsync(() => {
    runSearch('bonhomie seattle', makeEntityResponse('bonhomie seattle', {
      results: [makeResult({ title: 'Bonhomie Coffee Bar', url: 'https://www.bonhomiecoffee.co/' })],
    }));
    drainSummarize();
    harness.detectChanges();

    askFollowup('oat milk?');
    http.expectOne(r => r.url.endsWith('/find/followup'))
      .flush({ success: true, mode: 'answer', answered: false, answer: '', sources: [], searchQuery: 'bonhomie coffee oat milk' });
    tick();
    harness.detectChanges();

    expect(root().querySelector('.find-followup__text')?.textContent).toContain('don’t say');
    (root().querySelector('.find-followup__search') as HTMLButtonElement).click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.query).toBe('bonhomie coffee oat milk');
    req.flush(makeEntityResponse('bonhomie coffee oat milk'));
    tick();
    drainSummarize();
  }));

  it('runs a new search when a follow-up asks for something else', fakeAsync(() => {
    runSearch('bonhomie seattle', makeEntityResponse('bonhomie seattle', {
      results: [makeResult({ title: 'Bonhomie Coffee Bar', url: 'https://www.bonhomiecoffee.co/' })],
    }));
    drainSummarize();
    harness.detectChanges();

    askFollowup('anything cheaper nearby?');
    http.expectOne(r => r.url.endsWith('/find/followup'))
      .flush({ success: true, mode: 'search', answered: false, answer: '', sources: [], searchQuery: 'cheap coffee near me' });
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.query).toBe('cheap coffee near me');
    req.flush(makeLocalResponse('cheap coffee near me'));
    tick();
    drainSummarize();
    expect(component.currentFollowup).toBeNull();
  }));

  function makeWatch(overrides: Partial<FindWatch> = {}): FindWatch {
    return {
      id: 'w1', query: 'tree runners', url: 'https://example.com/result', title: 'Tree Runner', kind: 'price',
      createdAt: Date.now(), expiresAt: Date.now() + 30 * 86400000, expired: false, lastCheckedAt: null,
      lastChange: null, changed: false, current: '$100.00', ...overrides,
    };
  }

  it('watches a result and stops watching it', fakeAsync(() => {
    runSearch('tree runners', makeEntityResponse('tree runners'));
    drainSummarize();
    harness.detectChanges();

    const watchButton = () => root().querySelector('.find-action--watch') as HTMLButtonElement;
    expect(watchButton().textContent).toContain('Watch');
    watchButton().click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/watches'));
    expect(req.request.body).toEqual(jasmine.objectContaining({ query: 'tree runners', url: 'https://example.com/result', queryType: 'entity' }));
    expect(req.request.body.deviceId).toMatch(/^[A-Za-z0-9-]{16,}$/);
    req.flush({ success: true, watch: makeWatch() });
    tick();
    harness.detectChanges();

    expect(watchButton().getAttribute('aria-pressed')).toBe('true');
    expect(root().querySelector('.find-watch-message')?.textContent).toContain('every few hours');
    expect(localStorage.getItem('find.hasWatches')).toBe('on');

    watchButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/watches/remove')).flush({ success: true });
    tick();
    harness.detectChanges();
    expect(watchButton().getAttribute('aria-pressed')).toBe('false');
  }));

  it('explains the limit when a device already watches 10 finds', fakeAsync(() => {
    runSearch('tree runners', makeEntityResponse('tree runners'));
    drainSummarize();
    harness.detectChanges();

    (root().querySelector('.find-action--watch') as HTMLButtonElement).click();
    tick();
    // A failed request is retried once against the hosted API (postWithLocalFallback).
    for (let attempt = 0; attempt < 2; attempt++) {
      http.expectOne(r => r.url.endsWith('/find/watches'))
        .flush({ success: false, message: 'You can watch up to 10 finds. Remove one to add another.' }, { status: 409, statusText: 'Conflict' });
      tick();
    }
    harness.detectChanges();
    expect(root().querySelector('.find-watch-message')?.textContent).toContain('up to 10 finds');
  }));

  it('lists watches in History, badges changes, and marks them seen', fakeAsync(() => {
    localStorage.setItem('find.hasWatches', 'on');
    component.refreshWatches();
    http.expectOne(r => r.url.endsWith('/find/watches/list')).flush({ success: true, watches: [
      makeWatch({ id: 'w1', changed: true, lastChange: { at: Date.now() - 3600000, summary: 'Price dropped from $100.00 to $85.00' } }),
      makeWatch({ id: 'w2', title: 'Bonhomie', kind: 'hours', current: '', lastCheckedAt: Date.now() - 600000 }),
    ] });
    harness.detectChanges();
    expect(root().querySelector('.find-tab__badge')?.textContent?.trim()).toBe('1');

    byLabel('Search history').click();
    http.expectOne(r => r.url.endsWith('/find/watches/list')).flush({ success: true, watches: [
      makeWatch({ id: 'w1', changed: true, lastChange: { at: Date.now() - 3600000, summary: 'Price dropped from $100.00 to $85.00' } }),
      makeWatch({ id: 'w2', title: 'Bonhomie', kind: 'hours', current: '', lastCheckedAt: Date.now() - 600000 }),
    ] });
    http.expectOne(r => r.url.endsWith('/find/watches/seen')).flush({ success: true });
    harness.detectChanges();

    const items = Array.from(root().querySelectorAll('.find-watching__item'));
    expect(items.length).toBe(2);
    expect(items[0].classList).toContain('find-watching__item--changed');
    expect(items[0].querySelector('.find-watching__status')?.textContent).toContain('Price dropped from $100.00 to $85.00 · 1h ago');
    expect(items[1].querySelector('.find-watching__status')?.textContent).toContain('No changes yet · checked 10m ago');
    expect(root().querySelector('.find-tab__badge')).toBeNull();
  }));

  it('offers Save to Knowledge, opening Docs with the result filled in', fakeAsync(() => {
    runSearch('bonhomie seattle', makeEntityResponse('bonhomie seattle', {
      results: [makeResult({ title: 'Bonhomie Coffee Bar', summary: 'Haitian coffee bar.', url: 'https://www.bonhomiecoffee.co/', pills: ['Coffee shop', '0.4 mi'] })],
    }));
    drainSummarize();

    const save = component.currentActions.find(action => action.key === 'knowledge')!;
    expect(save.label).toBe('Save to Knowledge');
    const link = new URL(save.href!);
    expect(link.origin + link.pathname).toBe('https://docs.16ahead.com/knowledge/save');
    expect(link.searchParams.get('q')).toBe('bonhomie seattle');
    expect(link.searchParams.get('title')).toBe('Bonhomie Coffee Bar');
    expect(link.searchParams.get('url')).toBe('https://www.bonhomiecoffee.co/');
    expect(link.searchParams.get('keywords')).toBe('Coffee shop');
    expect(link.searchParams.get('answer')).toContain('Haitian coffee bar.');
  }));

  it('lists every location of a business inside its one result', fakeAsync(() => {
    runSearch('bonhomie seattle', makeEntityResponse('bonhomie seattle', {
      results: [makeResult({
        title: 'Bonhomie Coffee Bar',
        url: 'https://www.bonhomiecoffee.co/',
        address: '2800 1st Ave, Seattle, WA 98121',
        locations: [
          { name: 'Bonhomie Coffee Bar (at Labour Temple)', address: '2800 1st Ave, Seattle, WA 98121', mapsUrl: 'https://maps.google.com/?cid=1' },
          { name: 'Bonhomie Coffee Bar (at Tower 1201)', address: '1201 3rd Ave, Seattle, WA 98101', mapsUrl: 'https://maps.google.com/?cid=2', distance: '0.3 mi' },
        ],
      })],
    }));
    drainSummarize();
    harness.detectChanges();

    const places = Array.from(root().querySelectorAll('.find-locations__place strong')).map(el => el.textContent?.trim());
    expect(places).toEqual(['Labour Temple', 'Tower 1201']);
    expect(root().querySelector('.find-locations h3')?.textContent?.trim()).toBe('2 locations');
    expect(root().querySelector('.find-locations__distance')?.textContent?.trim()).toBe('0.3 mi');
    expect(root().querySelector('.find-business-address')).toBeNull();
  }));

  it('works out how far each location is on the device when the search sent no position', fakeAsync(() => {
    spyOn(navigator.permissions, 'query').and.resolveTo({ state: 'prompt' } as PermissionStatus);
    runSearch('bonhomie coffee', makeEntityResponse('bonhomie coffee', {
      results: [makeResult({
        title: 'Bonhomie Coffee Bar',
        url: 'https://www.bonhomiecoffee.co/',
        locations: [
          { name: 'Bonhomie Coffee Bar (at Labour Temple)', address: '2800 1st Ave, Seattle, WA 98121', latitude: 47.6175, longitude: -122.3530 },
          { name: 'Bonhomie Coffee Bar (at Tower 1201)', address: '1201 3rd Ave, Seattle, WA 98101', latitude: 47.6075, longitude: -122.3365 },
        ],
      })],
    }));
    drainSummarize();
    harness.detectChanges();

    expect(root().querySelector('.find-locations__distance')).toBeNull();
    (root().querySelector('.find-locations__how-far') as HTMLButtonElement).click();
    flushMicrotasks();
    harness.detectChanges();

    const rows = Array.from(root().querySelectorAll('.find-locations__item')).map(row => [
      row.querySelector('.find-locations__place strong')?.textContent?.trim(),
      row.querySelector('.find-locations__distance')?.textContent?.trim(),
    ]);
    expect(rows).toEqual([['Tower 1201', '1.8 mi'], ['Labour Temple', '2.7 mi']]);
    expect(root().querySelector('.find-locations__how-far')).toBeNull();
  }));

  it('shows how far each location is without a tap when the browser already allows location', fakeAsync(() => {
    spyOn(navigator.permissions, 'query').and.resolveTo({ state: 'granted' } as PermissionStatus);
    runSearch('bonhomie coffee', makeEntityResponse('bonhomie coffee', {
      results: [makeResult({
        title: 'Bonhomie Coffee Bar',
        url: 'https://www.bonhomiecoffee.co/',
        locations: [
          { name: 'Bonhomie Coffee Bar (at Labour Temple)', address: '2800 1st Ave, Seattle, WA 98121', latitude: 47.6175, longitude: -122.3530 },
          { name: 'Bonhomie Coffee Bar (at Tower 1201)', address: '1201 3rd Ave, Seattle, WA 98101', latitude: 47.6075, longitude: -122.3365 },
        ],
      })],
    }));
    drainSummarize();
    flushMicrotasks();
    harness.detectChanges();

    const rows = Array.from(root().querySelectorAll('.find-locations__item')).map(row => [
      row.querySelector('.find-locations__place strong')?.textContent?.trim(),
      row.querySelector('.find-locations__distance')?.textContent?.trim(),
    ]);
    expect(rows).toEqual([['Tower 1201', '1.8 mi'], ['Labour Temple', '2.7 mi']]);
    expect(root().querySelector('.find-locations__how-far')).toBeNull();
  }));

  it('shows a past search in the History tab', fakeAsync(() => {
    runSearch('injera near me', makeLocalResponse('injera near me'));

    byLabel('Search history').click();
    harness.detectChanges();

    expect(component.activeView).toBe('history');
    const entries = Array.from(root().querySelectorAll('.find-history-list li')).map(li => li.textContent?.trim());
    expect(entries.some(text => text?.includes('injera near me'))).toBeTrue();
  }));

  it('shows the About panel from the Info tab', fakeAsync(() => {
    byLabel('About Find').click();
    harness.detectChanges();

    expect(component.activeView).toBe('info');
    expect(root().querySelector('.find-info-screen h2')?.textContent).toContain('About Find');
  }));

  it('Info starts with Use my location, then the cards, with no footer or credits (Ty, 2026-11-22)', fakeAsync(() => {
    expect(root().querySelector('.find-search-screen app-site-footer')).toBeNull();

    byLabel('About Find').click();
    harness.detectChanges();

    const info = root().querySelector('.find-info-screen')!;
    expect(info.querySelector('app-site-footer')).toBeNull();
    expect(info.querySelector('.find-info-built')).toBeNull();
    const setting = info.querySelector('.find-info-setting')!;
    const firstCard = info.querySelector('.find-info-body')!;
    expect(setting.textContent).toContain('Use my location');
    expect(setting.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(firstCard.textContent).toContain('Help and how-to videos');
  }));

  // --- Find Score (2026-11-17) ---

  function makeProfile(overrides: Record<string, unknown> = {}) {
    return {
      nickname: 'Finder 4821', hasNickname: false, publicCode: 'AbCd1234', score: 412, weekScore: 60, weekKey: '2026-11-16',
      rank: { name: 'Tracker', min: 250, level: 2, next: { name: 'Sleuth', min: 750, toGo: 338 } },
      streak: { count: 4, best: 6, lastDay: '2026-11-17' }, searchCount: 31, imported: true, hasRecoveryCode: false,
      shareUrl: 'https://find.16ahead.com/p/AbCd1234',
      badges: [
        { id: 'rebel', group: 'searches', title: 'The Rebel', copy: 'x', icon: 'rebel', goal: '1 search', state: 'earned', earnedAt: 1 },
        { id: 'streak-7', group: 'streaks', title: 'Week Strong', copy: 'x', icon: 'streak', goal: '7-day streak', state: 'locked' },
        { id: 'collector-words', group: 'cards', title: 'Wordsmith', copy: 'x', icon: 'collector', goal: 'Find this kind of card', state: 'locked' },
      ],
      ...overrides,
    };
  }

  it('a scored search shows the points it earned and a new badge, and sends the device', fakeAsync(() => {
    const score = {
      points: 12, reasons: [], total: 12, weekScore: 12, rankUp: null, streak: 1,
      rank: { name: 'Scout', min: 0, level: 1, next: { name: 'Tracker', min: 250, toGo: 238 } },
      newBadges: [{ id: 'rebel', group: 'searches', title: 'The Rebel', copy: 'You go find it yourself.', icon: 'rebel', state: 'earned' }],
    };
    component.query = 'space needle';
    harness.detectChanges();
    submitButton().click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(req.request.body.deviceId).toMatch(/^[A-Za-z0-9-]{16,64}$/);
    req.flush(makeEntityResponse('space needle', { score } as Partial<FindSearchResponse>));
    tick();
    harness.detectChanges();
    drainSummarize();

    expect(component.pendingAwardUnlock?.title).toBe('The Rebel');
    expect(root().querySelector('.find-award-unlock__title')?.textContent).toContain('The Rebel');
    component.dismissAwardUnlock();
    harness.detectChanges();
    expect(root().querySelector('.find-footer__points')?.textContent).toContain('+12 points');
    // The first scored search of a visit loads the whole profile.
    http.expectOne(r => r.url.endsWith('/find/score/profile')).flush({ success: true, profile: makeProfile() });
    tick();
  }));

  it('a new rank shows before a new badge', fakeAsync(() => {
    const score = {
      points: 25, reasons: [], total: 260, weekScore: 40, rankUp: 'Tracker', streak: 3,
      rank: { name: 'Tracker', min: 250, level: 2, next: { name: 'Sleuth', min: 750, toGo: 490 } },
      newBadges: [{ id: 'streak-3', group: 'streaks', title: 'Three in a Row', copy: 'x', icon: 'streak', state: 'earned' }],
    };
    runSearch('space needle', makeEntityResponse('space needle', { score } as Partial<FindSearchResponse>));
    expect(component.pendingAwardUnlock?.eyebrow).toBe('New Rank');
    expect(component.pendingAwardUnlock?.title).toBe('Tracker');
    expect(component.pendingAwardUnlock?.copy).toContain('490 more to Sleuth');
    http.expectOne(r => r.url.endsWith('/find/score/profile')).flush({ success: true, profile: makeProfile() });
    tick();
  }));

  it('Awards shows the rank, points, streak and badges by kind, and saves a nickname', fakeAsync(() => {
    byLabel('Awards').click();
    http.expectOne(r => r.url.endsWith('/find/score/profile')).flush({ success: true, profile: makeProfile() });
    tick();
    harness.detectChanges();

    const screen = root().querySelector('.find-awards-screen')!;
    expect(screen.querySelector('.find-score-card__rank-name')?.textContent).toContain('Tracker');
    expect(screen.querySelector('.find-score-card__points')?.textContent).toContain('412');
    expect(screen.textContent).toContain('338 to Sleuth');
    expect(screen.textContent).toContain('4-day streak');
    expect(Array.from(screen.querySelectorAll('.find-awards-group__title')).map(el => el.textContent?.trim())).toEqual(['Searches', 'Streaks', 'Cards']);
    expect(screen.textContent).toContain('7-day streak');

    component.startNicknameEdit();
    component.nicknameDraft = 'Vikki';
    component.saveNickname();
    const save = http.expectOne(r => r.url.endsWith('/find/score/nickname'));
    expect(save.request.body).toEqual({ deviceId: jasmine.any(String), nickname: 'Vikki' });
    save.flush({ success: true, profile: makeProfile({ nickname: 'Vikki', hasNickname: true }) });
    tick();
    harness.detectChanges();
    expect(component.editingNickname).toBeFalse();
    expect(screen.querySelector('.find-score-card__name strong')?.textContent).toContain('Vikki');

    // The rank chip on the home screen comes from the same profile.
    component.resetToSearch();
    harness.detectChanges();
    expect(root().querySelector('.find-rank-chip')?.textContent).toContain('Tracker · 412');
  }));

  it('a rejected nickname says why', fakeAsync(() => {
    byLabel('Awards').click();
    http.expectOne(r => r.url.endsWith('/find/score/profile')).flush({ success: true, profile: makeProfile() });
    tick();
    component.startNicknameEdit();
    component.nicknameDraft = 'Find Admin';
    component.saveNickname();
    // Tests run on localhost, so the local emulator is asked first and the hosted API after it.
    for (let round = 0; round < 2; round++) {
      http.expectOne(r => r.url.endsWith('/find/score/nickname')).flush({ success: false, message: 'Please pick a different nickname.' }, { status: 400, statusText: 'Bad Request' });
      tick();
    }
    expect(component.nicknameError).toBe('Please pick a different nickname.');
    expect(component.editingNickname).toBeTrue();
  }));

  it('plays a Daily Find: start, search in Find, answer, and see how others did (2026-11-17)', fakeAsync(() => {
    const base = { available: true, date: '2026-11-17', question: 'What year did the Space Needle open?' };
    component.setView('daily');
    harness.detectChanges();
    http.match(r => r.url.endsWith('/find/daily')).forEach(pending => pending.flush({ success: true, daily: { ...base, status: 'new', searches: 0 } }));
    tick();
    harness.detectChanges();
    const screen = () => root().querySelector('[data-cy="find-daily-shell"]')!;
    expect(screen().textContent).toContain('What year did the Space Needle open?');

    screen().querySelector<HTMLButtonElement>('.fdy__primary')!.click();
    const start = http.expectOne(r => r.url.endsWith('/find/daily/start'));
    expect(start.request.body.date).toBe('2026-11-17');
    start.flush({ success: true, daily: { ...base, status: 'playing', searches: 0 } });
    tick();
    harness.detectChanges();
    expect(screen().textContent).toContain('answers show up after your first search');

    // The search runs in Find, tagged for today's question.
    component.runDailySearch('space needle opened year');
    tick();
    const search = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(search.request.body.dailyDate).toBe('2026-11-17');
    search.flush(makeEntityResponse('space needle opened year', { daily: { date: '2026-11-17', searches: 1 } } as Partial<FindSearchResponse>));
    tick();
    harness.detectChanges();
    drainSummarize();
    // The first counted search unlocks the choices.
    http.match(r => r.url.endsWith('/find/daily')).forEach(pending => pending.flush({ success: true, daily: { ...base, status: 'playing', searches: 1, choices: ['1958', '1962', '1965', '1970'] } }));
    tick();
    harness.detectChanges();
    expect(root().querySelector('.find-daily-banner')).toBeTruthy();

    component.setView('daily');
    harness.detectChanges();
    http.match(r => r.url.endsWith('/find/daily')).forEach(pending => pending.flush({ success: true, daily: { ...base, status: 'playing', searches: 1, choices: ['1958', '1962', '1965', '1970'] } }));
    tick();
    harness.detectChanges();
    const choices = Array.from(screen().querySelectorAll<HTMLButtonElement>('.fdy__choice'));
    expect(choices.map(choice => choice.textContent?.trim())).toEqual(['1958', '1962', '1965', '1970']);
    choices[1].click();
    const answer = http.expectOne(r => r.url.endsWith('/find/daily/answer'));
    expect(answer.request.body).toEqual(jasmine.objectContaining({ date: '2026-11-17', choice: 1 }));
    answer.flush({ success: true, daily: { ...base, status: 'answered', searches: 1, choices: ['1958', '1962', '1965', '1970'],
      result: { choice: 1, correct: true, answerIndex: 1, points: 100, beat: 72, explanation: 'It opened in 1962.', sourceUrl: 'https://www.spaceneedle.com/history', sourceTitle: 'History' } } });
    tick();
    harness.detectChanges();
    expect(screen().textContent).toContain('Right!');
    expect(screen().textContent).toContain('100');
    expect(screen().textContent).toContain('You beat 72% of Finders today.');
  }));

  it('crews: the board ranks this week, and an invite link joins (2026-11-17)', fakeAsync(() => {
    byLabel('Awards').click();
    http.expectOne(r => r.url.endsWith('/find/score/profile')).flush({ success: true, profile: makeProfile({ weekTop: 10, badges: [
      { id: 'seen-them-all', group: 'cards', title: 'Seen Them All', copy: 'x', icon: 'all-cards', state: 'earned', rarity: 2.5, rare: true },
    ] }) });
    tick();
    harness.detectChanges();
    http.expectOne(r => r.url.endsWith('/find/crews')).flush({ success: true, crews: [{
      code: 'K7M3QX', name: 'Family', inviteUrl: 'https://find.16ahead.com/?crew=K7M3QX', isOwner: true, week: '2026-11-16',
      members: [
        { place: 1, nickname: 'Vikki', publicCode: 'AAAAAAAA', you: false, weekScore: 340, score: 2140, rank: 'Detective', streak: 18, dailyToday: 85 },
        { place: 2, nickname: 'Ty', publicCode: 'BBBBBBBB', you: true, weekScore: 120, score: 412, rank: 'Tracker', streak: 4, dailyToday: null },
      ] }] });
    tick();
    harness.detectChanges();
    const screen = root().querySelector('.find-awards-screen')!;
    const rows = Array.from(screen.querySelectorAll('.fcr__board li')).map(row => row.textContent?.replace(/\s+/g, ' ').trim());
    expect(rows[0]).toContain('Vikki');
    expect(rows[0]).toContain('Daily 85');
    expect(rows[0]).toContain('340');
    expect(rows[1]).toContain('(you)');
    expect(screen.textContent).toContain('Top 10% this week');
    expect(screen.textContent).toContain('Rare');
    expect(screen.textContent).toContain('2.5% of Finders');
  }));

  it('a slow search offers "Let me know when it\'s ready" and flags the tab when it finishes (2026-11-17)', fakeAsync(() => {
    component.query = 'slow search';
    harness.detectChanges();
    submitButton().click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/search'));
    tick(7000);
    harness.detectChanges();
    expect(root().querySelector('.find-ready__ask')).toBeNull();
    tick(1500);
    harness.detectChanges();
    root().querySelector<HTMLButtonElement>('.find-ready__ask')!.click();
    harness.detectChanges();
    expect(root().querySelector('.find-ready')?.textContent).toContain('We’ll let you know');

    spyOnProperty(document, 'hidden').and.returnValue(true);
    const before = document.title;
    req.flush(makeEntityResponse('slow search'));
    tick();
    harness.detectChanges();
    drainSummarize();
    expect(document.title).toBe('Ready: slow search · Find');
    document.title = before;
  }));

  it('shows the awards progress from the Awards tab', fakeAsync(() => {
    byLabel('Awards').click();
    harness.detectChanges();

    expect(component.activeView).toBe('awards');
    expect(root().querySelector('.find-awards-screen')).toBeTruthy();
  }));

  it('shares a short link to the current result from the Share tab', fakeAsync(() => {
    runSearch('sushi in seattle', makeEntityResponse('sushi in seattle'));
    drainSummarize();

    const shareSpy = jasmine.createSpy('share').and.returnValue(Promise.resolve());
    (navigator as unknown as { share: unknown }).share = shareSpy;

    byLabel('Share result').click();
    tick();
    const req = http.expectOne(r => r.url.endsWith('/find/share'));
    expect(req.request.body).toEqual(jasmine.objectContaining({ query: 'sushi in seattle', title: 'Example Result', url: 'https://example.com/result' }));
    req.flush({ success: true, id: 'AbCdEfGhIj', url: 'https://find.16ahead.com/s/AbCdEfGhIj' });
    tick();
    harness.detectChanges();

    expect((root().querySelector('.find-share-panel__link') as HTMLInputElement).value).toBe('https://find.16ahead.com/s/AbCdEfGhIj');
    (root().querySelector('.find-share-panel__primary') as HTMLButtonElement).click();
    tick();
    expect(shareSpy).toHaveBeenCalledWith({ title: 'Example Result', url: 'https://find.16ahead.com/s/AbCdEfGhIj' });
    harness.detectChanges();
    expect(root().querySelector('.find-share-panel')).toBeNull();
  }));

  it('still offers a plain link when the short link can\'t be made', fakeAsync(() => {
    runSearch('sushi in seattle', makeEntityResponse('sushi in seattle'));
    drainSummarize();

    byLabel('Share result').click();
    tick();
    for (const pending of http.match(r => r.url.endsWith('/find/share'))) pending.flush('down', { status: 500, statusText: 'Error' });
    tick();
    for (const pending of http.match(r => r.url.endsWith('/find/share'))) pending.flush('down', { status: 500, statusText: 'Error' });
    tick();
    harness.detectChanges();

    expect(component.sharePanel?.loading).toBeFalse();
    expect(component.sharePanel?.url).toBe('https://find.16ahead.com/?query=sushi%20in%20seattle');
    component.closeSharePanel();
  }));

  // --- Redesign: image rule, headlines, pager, feedback row ---

  it('puts a result\'s own image in the hero spot', fakeAsync(() => {
    runSearch('coffee', makeEntityResponse('coffee', {
      results: [makeResult({ imageUrl: 'https://example.com/photo.jpg' })],
    }));

    expect(component.imageState).toBe('own');
    expect(root().querySelector('.find-media__hero img')?.getAttribute('src')).toBe('https://example.com/photo.jpg');
    expect(root().querySelector('.find-media__thumb')).toBeNull();
  }));

  it('shows Find\'s default artwork only as a thumbnail, never the hero', fakeAsync(() => {
    runSearch('nba scores', makeEntityResponse('nba scores'));

    expect(component.imageState).toBe('fallback');
    expect(root().querySelector('.find-media__hero')).toBeNull();
    expect(root().querySelector('.find-media__thumb')?.getAttribute('src')).toBe('/fallback/find-sports.png');
  }));

  it('lets the text take the width when there is no image', fakeAsync(() => {
    runSearch('coffee', makeEntityResponse('coffee'));

    expect(component.imageState).toBe('none');
    expect(root().querySelector('.find-media--none')).toBeTruthy();
  }));

  it('renders an RSS sports headline with source, time, actions and attribution, without summarizing it', fakeAsync(() => {
    const now = Date.now();
    component.query = 'sports news';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/search')).flush(makeHeadlineResponse('sports news', [
      makeResult({ title: 'Chiefs rally late', url: 'https://www.cbssports.com/a', rssSource: 'CBS Sports', publishedAt: new Date(now - 4 * 3600000).toISOString() }),
      makeResult({ title: 'Arsenal go top', url: 'https://www.bbc.co.uk/sport/b', rssSource: 'BBC Sport', publishedAt: new Date(now - 2 * 3600000).toISOString(), rank: 2 }),
    ]));
    tick();
    harness.detectChanges();
    http.expectNone(r => r.url.endsWith('/find/summarize'));

    expect(component.isHeadlineMode).toBeTrue();
    expect(root().querySelector('.find-source-row')?.textContent).toContain('CBS Sports');
    expect(root().querySelector('.find-source-row')?.textContent).toContain('4h ago');
    expect(root().querySelector('.find-media__thumb')?.getAttribute('src')).toBe('/fallback/find-sports.png');
    expect(root().querySelector('.find-action--primary')?.getAttribute('href')).toBe('https://www.cbssports.com/a');
    expect(root().querySelector('.find-action--primary')?.textContent).toContain('Read on CBS Sports');
    expect(component.pagerNext?.label).toBe('Next · BBC Sport · 2h ago');
    expect(root().querySelector('.find-footer__meta')?.textContent).toContain('From CBS Sports and BBC Sport · updated hourly');
  }));

  it('merges ESPN headlines fetched in the browser into the sports headlines, after the ones with photos', fakeAsync(() => {
    const now = Date.now();
    const espnXml = `<?xml version="1.0"?><rss version="2.0"><channel><item>
      <title><![CDATA[Rams lineman suspended two games]]></title>
      <description><![CDATA[The NFL suspended Alaric Jackson.]]></description>
      <link><![CDATA[https://www.espn.com/nfl/story/_/id/1]]></link>
      <pubDate>${new Date(now - 1 * 3600000).toUTCString()}</pubDate>
    </item></channel></rss>`;
    fetchSpy.and.callFake(async (url: string) => url === 'https://www.espn.com/espn/rss/nfl/news'
      // A plain object: a real Response reads its body outside fakeAsync.
      ? { ok: true, status: 200, text: async () => espnXml } as Response
      : { ok: false, status: 404, text: async () => '' } as Response);

    runSearch('sports news', makeHeadlineResponse('sports news', [
      makeResult({ title: 'Chiefs rally late', url: 'https://www.cbssports.com/a', rssSource: 'CBS Sports', publishedAt: new Date(now - 4 * 3600000).toISOString() }),
      makeResult({ title: 'Arsenal go top', url: 'https://www.bbc.co.uk/sport/b', rssSource: 'BBC Sport', publishedAt: new Date(now - 2 * 3600000).toISOString(), rank: 2 }),
    ]));

    expect(fetchSpy).toHaveBeenCalledWith('https://www.espn.com/espn/rss/news', jasmine.anything());
    // ESPN's feeds have no photos, so its stories come after the others.
    expect(component.allResults.map(card => card.rssSource)).toEqual(['BBC Sport', 'CBS Sports', 'ESPN']);
    expect(component.allResults[2].title).toBe('Rams lineman suspended two games');
    expect(component.allResults.map(card => card.rank)).toEqual([1, 2, 3]);
    expect(root().querySelector('.find-footer__meta')?.textContent).toContain('ESPN');
  }));

  it('does not fetch browser headlines for other searches', fakeAsync(() => {
    runSearch('bonhomie seattle', makeEntityResponse('bonhomie seattle'));
    // The only fetches allowed are the TODD Market strip ("From local stores")
    // and the app's own sounds, which SoundService preloads at startup.
    const urls = fetchSpy.calls.allArgs().map(([url]) => String(url));
    expect(urls.filter(url => !url.startsWith('https://16ahead.store/') && !url.startsWith('assets/sounds/'))).toEqual([]);
  }));

  it('leaves TODD Market\'s strip off searches that aren\'t shopping', fakeAsync(() => {
    runSearch('bonhomie seattle', makeEntityResponse('bonhomie seattle'));
    expect(root().querySelector('app-market-strip')).toBeNull();
    expect(fetchSpy.calls.allArgs().map(([url]) => String(url)).filter(url => url.startsWith('https://16ahead.store/'))).toEqual([]);
  }));

  it('puts TODD Market\'s strip under the result for a shopping search', fakeAsync(() => {
    runSearch('linen dress', { ...makeEntityResponse('linen dress'), shoppingIntent: true });
    const strip = root().querySelector('app-market-strip');
    const body = root().querySelector('.find-body');
    expect(strip).not.toBeNull();
    // eslint-disable-next-line no-bitwise
    expect(body!.compareDocumentPosition(strip!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }));

  it('adds the TODD summary under a place without replacing its hours or text', fakeAsync(() => {
    const week = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
      .map(day => ({ day, periods: [{ open: '8am', close: '3pm' }] }));
    component.query = 'restaurants near me';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/search')).flush({
      ...makeLocalResponse('restaurants near me'),
      results: [makeResult({ title: "Young's Restaurant", summary: 'Chinese and American breakfast and brunch.', address: '9413 16th Ave SW, Seattle, WA', hours: { days: week } })],
    });
    tick();
    http.expectOne(r => r.url.endsWith('/find/summarize')).flush({
      answer: "Young's Restaurant closes at 3:00 pm.",
      hours: { days: [{ day: 'Tuesday', periods: [{ open: '8am', close: '8pm' }] }] },
    });
    tick();
    harness.detectChanges();

    expect(component.currentBusinessHours?.days.length).toBe(7);
    expect(root().querySelector('.find-card-summary')?.textContent).toContain('Chinese and American breakfast and brunch.');
    expect(root().querySelector('.find-ai-summary')?.textContent).toContain("Young's Restaurant closes at 3:00 pm.");
  }));

  it('fills the Images row from the sources when a top pick has no references', fakeAsync(() => {
    runSearch('ethiopian cultural dress', makeEntityResponse('ethiopian cultural dress', {
      results: [
        makeResult({ url: 'https://ethiopian.store/', displayUrl: 'ethiopian.store', imageUrl: '' }),
        makeResult({ rank: 2, url: 'https://en.wikipedia.org/wiki/Clothing_in_Ethiopia', displayUrl: 'wikipedia.org', imageUrl: 'https://img.example.com/w.jpg' }),
        makeResult({ rank: 3, url: 'https://shop.example/kemis', displayUrl: 'shop.example', imageUrl: 'https://img.example.com/k.jpg' }),
      ],
    }));

    expect(component.answerImages.map(pic => pic.url)).toEqual(['https://en.wikipedia.org/wiki/Clothing_in_Ethiopia', 'https://shop.example/kemis']);
    // A plain property, rebuilt only when its inputs change: a new array on
    // every change check made *ngFor rebuild the tiles and slowed the page.
    const before = component.answerImages;
    harness.detectChanges();
    harness.detectChanges();
    expect(component.answerImages).toBe(before);
    // Closed until tapped: nothing downloads before the user asks.
    expect(root().querySelectorAll('.find-answer-images img').length).toBe(0);
    const show = root().querySelector<HTMLButtonElement>('.find-answer-images__show')!;
    expect(show.textContent).toContain('Show images (2)');
    show.click();
    harness.detectChanges();
    expect(root().querySelectorAll('.find-answer-images__item').length).toBe(2);
  }));

  it('shows the references\' images under the answer, without the hero or Find artwork', fakeAsync(() => {
    const hero = 'https://img.example.com/hero.jpg';
    runSearch('what to do with leftover turkey', makeEntityResponse('what to do with leftover turkey', {
      queryType: 'question',
      results: [
        makeResult({ url: 'https://a.com/1', displayUrl: 'a.com', imageUrl: hero }),
        makeResult({ rank: 2, url: 'https://b.com/2', displayUrl: 'b.com', imageUrl: 'https://img.example.com/b.jpg' }),
        makeResult({ rank: 3, url: 'https://c.com/3', displayUrl: 'c.com', imageUrl: 'https://find.16ahead.com/fallback/sources/c.png' }),
        makeResult({ rank: 4, url: 'https://d.com/4', displayUrl: 'd.com', imageUrl: 'https://img.example.com/d.jpg' }),
        makeResult({ rank: 5, url: 'https://e.com/5', displayUrl: 'e.com', imageUrl: 'https://img.example.com/not-a-reference.jpg' }),
      ],
      answer: {
        text: 'Make turkey pot pie or soup.',
        imageUrl: hero,
        references: ['a', 'b', 'c', 'd'].map((x, i) => ({ title: `Ref ${x}`, url: `https://${x}.com/${i + 1}`, displayUrl: `${x}.com`, sourceType: 'publisher' })),
      },
    } as Partial<FindSearchResponse>));

    // References first, then the other sources.
    expect(component.answerImages.map(pic => pic.image)).toEqual(['https://img.example.com/b.jpg', 'https://img.example.com/d.jpg', 'https://img.example.com/not-a-reference.jpg']);
    root().querySelector<HTMLButtonElement>('.find-answer-images__show')!.click();
    harness.detectChanges();
    const items = root().querySelectorAll<HTMLAnchorElement>('.find-answer-images__item');
    expect(items.length).toBe(3);
    expect(items[0].getAttribute('href')).toBe('https://b.com/2');
    expect(items[0].textContent).toContain('b.com');
    // The reference cards themselves stay text-only.
    expect(root().querySelectorAll('.find-question-source img').length).toBe(0);
  }));

  it('a question naming a place offers that place\'s providers; tapping searches them', fakeAsync(() => {
    const ask = (localOffer: FindSearchResponse['localOffer']) => makeEntityResponse('what do dentures cost in vancouver canada', {
      queryType: 'question',
      localOffer,
      results: [makeResult({ url: 'https://a.com/1', displayUrl: 'a.com' })],
      answer: { text: 'Between CAD 1,500 and 3,500.', references: [{ title: 'Ref', url: 'https://a.com/1', displayUrl: 'a.com', sourceType: 'publisher' }] },
    } as Partial<FindSearchResponse>);

    runSearch('what do dentures cost in vancouver canada', ask({ service: 'denturists', place: 'Vancouver, BC', query: 'denturists near Vancouver, BC' }));
    const offer = root().querySelector<HTMLButtonElement>('[data-cy="find-local-offer"]')!;
    expect(offer.textContent).toContain('See denturists near Vancouver, BC');

    // No place named, no offer.
    const withOffer = component.result;
    component.result = { ...withOffer!, localOffer: null };
    harness.detectChanges();
    expect(root().querySelector('[data-cy="find-local-offer"]')).toBeNull();
    component.result = withOffer;
    harness.detectChanges();
    const again = root().querySelector<HTMLButtonElement>('[data-cy="find-local-offer"]')!;

    again.click();
    tick();
    const search = http.expectOne(r => r.url.endsWith('/find/search'));
    expect(JSON.stringify(search.request.body)).toContain('denturists near Vancouver, BC');
    search.flush(makeLocalResponse('denturists near Vancouver, BC'));
    tick();
    drainSummarize();
    flush();
  }));

  it('a nearby shopping search: Store strip for the product, store page for a guide shop, summary about the store', fakeAsync(() => {
    component.query = 'where can i find dress shoes near me';
    harness.detectChanges();
    submitButton().click();
    tick();
    http.expectOne(r => r.url.endsWith('/find/search')).flush({
      ...makeLocalResponse('where can i find dress shoes near me'),
      shoppingIntent: true,
      productQuery: 'dress shoes',
      results: [
        makeResult({ title: 'LIKELIHOOD Seattle', url: 'https://likelihood.us', address: 'Seattle, WA', isGuideShop: true, findQuery: 'LIKELIHOOD Seattle' }),
        makeResult({ title: 'KAVU White Center', url: 'https://kavu.com', address: '9064 Delridge Wy SW, Seattle, WA 98106, USA' }),
      ],
    });
    tick();
    const summarize = http.expectOne(r => r.url.endsWith('/find/summarize'));
    expect(summarize.request.body.query).toBe('LIKELIHOOD Seattle');
    summarize.flush({ answer: '' });
    tick();
    harness.detectChanges();

    expect(root().querySelector('app-market-strip')).not.toBeNull();
    expect(fetchSpy.calls.allArgs().some(([, init]) => String(init?.body || '').includes('"query":"dress shoes"'))).toBeTrue();
    expect(component.currentActions.map(a => a.key)).toEqual(['store-page', 'site', 'copy-link', 'knowledge']);
    const storePage = root().querySelector<HTMLButtonElement>('[data-cy="find-store-page-action"]')!;
    expect(storePage.textContent).toContain('Store page');
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    storePage.click();
    expect(navigate.calls.mostRecent().args[1]?.queryParams?.['query']).toBe('LIKELIHOOD Seattle');
  }));

  it('formats relative publish times', () => {
    const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
    expect(component.relativeTime(ago(10 * 1000))).toBe('just now');
    expect(component.relativeTime(ago(12 * 60000))).toBe('12m ago');
    expect(component.relativeTime(ago(5 * 3600000))).toBe('5h ago');
    expect(component.relativeTime('')).toBe('');
  });

  it('steps through results with the arrow keys and the pager', fakeAsync(() => {
    runSearch('coffee', makeEntityResponse('coffee', {
      results: [makeResult({ title: 'Result A' }), makeResult({ title: 'Result B', rank: 2 })],
    }));

    expect(component.pagerPrevious).toEqual({ label: 'Back', title: 'New search' });
    // Arrow keys are ignored while an award overlay is up; the first search unlocks one.
    component.dismissAwardUnlock();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    harness.detectChanges();
    expect(component.resultIndex).toBe(1);
    expect(component.pagerPrevious).toEqual({ label: 'Previous', title: 'Result A' });
    expect(component.pagerNext).toBeNull();

    root().querySelector<HTMLButtonElement>('.find-pager__link--prev')!.click();
    harness.detectChanges();
    expect(component.resultIndex).toBe(0);
  }));

  it('shows a single Back pager with a label for weather', fakeAsync(() => {
    runSearch('weather', makeWeatherResponse('weather'));

    expect(root().querySelector('.find-pager__label')?.textContent).toContain('Weather');
    expect(root().querySelector('.find-pager__link--next')).toBeNull();
  }));

  it('posts a rating from the one-row feedback footer', fakeAsync(() => {
    runSearch('coffee', makeEntityResponse('coffee'));

    root().querySelector<HTMLButtonElement>('.find-footer__pill')!.click();
    const req = http.expectOne(r => r.url.endsWith('/find/feedback'));
    expect(req.request.body.rating).toBe('excellent');
    req.flush({});
    harness.detectChanges();
    expect(root().querySelector('.find-footer')?.textContent).toContain('Thanks for the feedback.');
  }));

  it('offers Visit site and Copy link on an ordinary web result', fakeAsync(() => {
    runSearch('eiffel tower history', makeEntityResponse('eiffel tower history'));

    expect(component.currentActions.map(a => a.shortLabel)).toEqual(['Site', 'Copy', 'Save']);
    expect(root().querySelector('.find-action--primary')?.getAttribute('href')).toBe('https://example.com/result');
  }));

  it('leads a place with Maps, then Call, Site and Copy', fakeAsync(() => {
    runSearch('youngs restaurant', makeEntityResponse('youngs restaurant', {
      queryType: 'local',
      results: [makeResult({ title: "Young's Restaurant", phone: '(206) 555-0142', address: '9828 16th Ave SW, Seattle, WA 98106' })],
    }));

    const actions = component.currentActions;
    expect(actions.map(a => a.shortLabel)).toEqual(['Go', 'Call', 'Site', 'Copy', 'Save']);
    expect(actions[0].href).toContain(encodeURIComponent('9828 16th Ave SW, Seattle, WA 98106'));
    expect(actions[1].href).toBe('tel:2065550142');
  }));

  it('searches Maps by name and city when a place has hours but no address', fakeAsync(() => {
    runSearch('youngs restaurant hours', makeEntityResponse('youngs restaurant hours', {
      results: [makeResult({
        title: "Young's Restaurant | Seattle, WA | View and Order Online",
        summary: 'Hours: Tuesday: 8am - 8pm',
        hours: { days: [{ day: 'Tuesday', periods: [{ open: '8am', close: '8pm' }] }] },
      })],
    }));

    const maps = component.currentActions[0];
    expect(maps.shortLabel).toBe('Go');
    expect(maps.href).toContain(encodeURIComponent("Young's Restaurant Seattle, WA"));
  }));

  it('reads a street address and city from separate title segments', fakeAsync(() => {
    runSearch('youngs restaurant', makeEntityResponse('youngs restaurant', {
      results: [makeResult({ title: "Young's Restaurant - 9413 16th Ave SW - Restaurants - Seattle, WA - EverOut Seattle" })],
    }));

    expect(component.currentBusinessName).toBe("Young's Restaurant");
    expect(component.currentBusinessAddress).toBe('9413 16th Ave SW, Seattle, WA');
    expect(component.currentActions.map(a => a.shortLabel)).toEqual(['Go', 'Site', 'Copy', 'Save']);
  }));

  it('opens a restaurant from a near-me list as its full page, for that exact place', fakeAsync(() => {
    runSearch('restaurants near me', makeEntityResponse('restaurants near me', {
      queryType: 'local',
      results: [
        makeResult({ title: "Young's Restaurant", summary: 'Diner', url: 'https://youngsrestaurantwhitecenter.com/', placeId: 'ChIJyoungs0001', entityType: 'restaurant' }),
        makeResult({ title: 'Tool Shed', summary: 'Hardware store', placeId: 'ChIJtoolshed01', entityType: 'store' }),
      ],
    }));

    expect(component.placeEntity).toEqual(jasmine.objectContaining({ type: 'restaurant', id: 'place:ChIJyoungs0001', name: "Young's Restaurant", label: 'Diner', website: 'https://youngsrestaurantwhitecenter.com/' }));
    const first = component.placeEntity;
    component.currentCard = component.allCards[0];
    expect(component.placeEntity).toBe(first);
    component.currentCard = component.allCards[1];
    expect(component.placeEntity).toBeNull();
  }));

  it('does not mistake a numbered list title for an address', fakeAsync(() => {
    runSearch('best pho', makeEntityResponse('best pho', {
      results: [makeResult({ title: '10 Best Pho Spots - Seattle, WA - The Infatuation' })],
    }));

    expect(component.currentBusinessAddress).toBe('');
    expect(component.currentActions.map(a => a.shortLabel)).toEqual(['Site', 'Copy', 'Save']);
  }));
});
