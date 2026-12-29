import { AfterViewInit, Directive, ElementRef, HostListener, OnDestroy, output } from '@angular/core';

@Directive({ selector: '[mcDialog]' })
export class DialogDirective implements AfterViewInit, OnDestroy {
  dialogClose = output<void>();
  private previous = document.activeElement as HTMLElement|null;
  constructor(private element: ElementRef<HTMLElement>) {}
  private focusable() { return Array.from(this.element.nativeElement.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')).filter(el=>el.getClientRects().length>0); }
  ngAfterViewInit() { queueMicrotask(()=>{ const target = this.focusable()[0] || this.element.nativeElement; target.setAttribute('tabindex', target.tagName==='SECTION'?'-1':target.getAttribute('tabindex')||'0'); target.focus(); }); }
  @HostListener('keydown',['$event']) keydown(event: KeyboardEvent) {
    if (event.key==='Escape') { event.preventDefault(); event.stopPropagation(); this.dialogClose.emit(); }
    if (event.key!=='Tab') return;
    const items=this.focusable(),first=items[0],last=items[items.length-1];
    if(!first){event.preventDefault();return;}
    if(event.shiftKey && document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first.focus();}
  }
  ngOnDestroy() { if(this.previous?.isConnected) this.previous.focus(); }
}
