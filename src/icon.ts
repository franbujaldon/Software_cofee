import { Component, input } from '@angular/core';

@Component({
  selector: 'mc-icon',
  template: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path [attr.d]="paths[name()] || paths['coffee']" /></svg>`,
  styles: [`:host{display:inline-flex;width:1.3em;height:1.3em;flex-shrink:0}svg{width:100%;height:100%}`]
})
export class IconComponent {
  name = input('coffee');
  paths: Record<string,string> = {
    coffee: 'M4 8h13v7a6.5 6.5 0 0 1-13 0V8Zm13 1h2a3 3 0 1 1 0 6h-2M3 21h16M7 2v2m4-2v2m4-2v2',
    orders: 'M8 3H5v18h14V3h-3M9 2h6v4H9ZM8 10h8m-8 4h8m-8 4h5',
    tables: 'M3 4h7v7H3Zm11 0h7v7h-7ZM3 15h7v6H3Zm11 0h7v6h-7Z',
    menu: 'M3 3h7a3 3 0 0 1 2 1 3 3 0 0 1 2-1h7v16h-7a3 3 0 0 0-2 1 3 3 0 0 0-2-1H3ZM12 4v16',
    history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2',
    settings: 'M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1Zm3 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
    bell: 'M5 17h14l-2-3V9A5 5 0 0 0 7 9v5Zm5 4h4M12 2v2',
    bill: 'M6 2h12v20l-3-2-3 2-3-2-3 2ZM9 7h6m-6 4h6m-6 4h4',
    plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', close: 'm6 6 12 12M6 18 18 6',
    check: 'm5 12 4 4L19 6', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2',
    logout: 'M9 3H4v18h5m5-14 5 5-5 5m-6-5h11', chevron: 'm9 5 7 7-7 7',
    qr: 'M3 3h6v6H3Zm12 0h6v6h-6ZM3 15h6v6H3Zm12 0h3v3h3v3h-6Zm6-3h-3m-6-6v3m0 3h3m-3 3v6',
    copy: 'M8 8h13v13H8ZM4 16H2V2h14v2', download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
    shield: 'M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6Zm-4 9 3 3 5-6',
    leaf: 'M20 3C5 2 1 10 6 16s15 2 14-13ZM4 21 16 9',
    bag: 'M4 7h16l1 14H3ZM8 8V6a4 4 0 0 1 8 0v2',
    edit: 'm15 4 5 5M4 20l5-1L21 7l-5-5L4 14Zm0 0 5-1-5-5',
    help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-3 6a3 3 0 1 1 4 3v2m-1 3h.01',
    wifi: 'M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0m-10 4a5 5 0 0 1 6 0m-3 4h.01',
    users: 'M8 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM2 21v-3a6 6 0 0 1 12 0v3m2-17a4 4 0 0 1 0 8m2 3a5 5 0 0 1 4 5v1',
    sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0-6v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2'
  };
}
