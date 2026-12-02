import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { Subscription } from 'rxjs';
import { FindEntity, FindExperienceService, FindGuideSection, FindGuideShop } from '../../services/find-experience.service';

/** Shops shown on the card; the rest are a tap away in the full guide. */
const SHOPS_ON_CARD = 6;

// A guide in regular search ("gifts seattle", "clothing charlotte"): the
// guide's own words and its first few shops, with the full guide and the
// usual results one tap away. Guides list independent shops only, so the
// search is never replaced, only led by the guide. A shop's name searches
// it in Find, where guide shops get their store page.
@Component( {
  selector: 'app-find-guide-card',
  standalone: true,
  imports: [ CommonModule ],
  templateUrl: './find-guide-card.component.html',
  styleUrls: [ '../entity-card/find-entity-card.component.css', './find-guide-card.component.css' ],
} )
export class FindGuideCardComponent implements OnChanges, OnDestroy {
  @Input( { required: true } ) entity!: FindEntity;
  @Input() query = '';
  @Input() moreCount: number | null = null;
  @Output() moreResults = new EventEmitter<void>();
  @Output() search = new EventEmitter<string>();

  guide?: FindGuideSection | null;
  shops: FindGuideShop[] = [];
  moreShops = 0;
  /** The guide page on this site: the entity's id is its path. */
  guideHref = '';
  logoStyle: Record<string, string> = {};
  brokenImages = new Set<string>();

  private sub?: Subscription;

  constructor ( private readonly findExperienceService: FindExperienceService ) { }

  ngOnChanges ( changes: SimpleChanges ): void {
    if ( !changes[ 'entity' ] || !this.entity ) return;
    this.sub?.unsubscribe();
    this.guide = undefined;
    this.shops = [];
    this.moreShops = 0;
    this.brokenImages = new Set();
    this.guideHref = this.entity.id;
    this.logoStyle = {};
    this.sub = this.findExperienceService.entitySection<FindGuideSection>( this.entity, 'guide' ).subscribe( {
      next: response => this.apply( response?.data ?? null ),
      error: () => this.apply( null ),
    } );
  }

  ngOnDestroy (): void {
    this.sub?.unsubscribe();
  }

  trackByIndex ( index: number ): number {
    return index;
  }

  openShop ( shop: FindGuideShop ): void {
    this.search.emit( `${ shop.name } ${ shop.city || this.guide?.city || '' }`.trim() );
  }

  imageFailed ( shop: FindGuideShop ): void {
    this.brokenImages = new Set( this.brokenImages ).add( shop.domain );
  }

  private apply ( guide: FindGuideSection | null ): void {
    this.guide = guide;
    if ( !guide ) return;
    this.shops = guide.shops.slice( 0, SHOPS_ON_CARD );
    this.moreShops = Math.max( 0, guide.shops.length - this.shops.length );
    this.guideHref = guide.path || this.entity.id;
    this.logoStyle = { background: `linear-gradient(135deg, ${ guide.colors.background }, ${ guide.colors.end })` };
  }
}
