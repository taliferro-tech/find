import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { FindHowToCardComponent } from './find-howto-card.component';
import { FindExperienceService } from '../../services/find-experience.service';

describe( 'FindHowToCardComponent with a 16Ahead video', () => {
  const ownSection = {
    video: { provider: '16ahead' as const, id: 'how-to-write-a-cold-email-that-gets-replies', title: 'How to write a cold email that gets replies', channel: '16Ahead', views: 0, durationSec: 67, duration: '1:07', thumbUrl: 'https://x/p.jpg', chapters: [ { title: 'Most cold emails get ignored', sec: 0 }, { title: 'One gap, one proof', sec: 14 } ], mp4: 'https://x/v.mp4', captions: '/videos/how-to-write-a-cold-email-that-gets-replies/captions.vtt', pageUrl: 'https://find.16ahead.com/videos/how-to-write-a-cold-email-that-gets-replies', aspect: '16:9' },
    stepChapters: [ 0, 14 ], moreUrl: 'https://find.16ahead.com/videos?q=how%20to%20write%20a%20cold%20email', moreLabel: 'More 16Ahead videos',
  };

  beforeEach( () => {
    TestBed.configureTestingModule( {
      imports: [ FindHowToCardComponent ],
      providers: [ { provide: FindExperienceService, useValue: { entitySection: ( _e: unknown, section: string ) => of( { data: section === 'video' ? ownSection : null } ) } } ],
    } );
  } );

  it( 'plays our mp4 in place with captions, links to its page, and points "more" at our library', () => {
    const fixture = TestBed.createComponent( FindHowToCardComponent );
    fixture.componentInstance.entity = { type: 'howto', name: 'write a cold email', id: 'write-a-cold-email' } as never;
    fixture.componentInstance.ngOnChanges( { entity: {} as never } );
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect( fixture.componentInstance.own ).toBeTrue();
    expect( el.querySelector( 'video[data-cy="find-howto-own-video"] source' )?.getAttribute( 'src' ) ).toBe( 'https://x/v.mp4' );
    expect( el.querySelector( 'track' )?.getAttribute( 'src' ) ).toBe( '/videos/how-to-write-a-cold-email-that-gets-replies/captions.vtt' );
    expect( el.querySelector( 'iframe' ) ).toBeNull();
    expect( el.querySelector( '[data-cy="find-howto-own-page"]' )?.getAttribute( 'href' ) ).toContain( '/videos/how-to-write-a-cold-email' );
    expect( fixture.componentInstance.moreLabel ).toBe( 'More 16Ahead videos' );
  } );

  it( 'a jump point seeks our video instead of loading YouTube', () => {
    const fixture = TestBed.createComponent( FindHowToCardComponent );
    fixture.componentInstance.entity = { type: 'howto', name: 'write a cold email', id: 'write-a-cold-email' } as never;
    fixture.componentInstance.ngOnChanges( { entity: {} as never } );
    fixture.detectChanges();
    const video: HTMLVideoElement = fixture.nativeElement.querySelector( 'video' );
    spyOn( video, 'play' ).and.returnValue( Promise.resolve() );
    fixture.componentInstance.playAt( 14 );
    expect( video.play ).toHaveBeenCalled();
    expect( fixture.componentInstance.embed ).toBeNull();
    expect( fixture.componentInstance.playing ).toBeTrue();
  } );
} );
