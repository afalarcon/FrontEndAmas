import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AdminOrders } from './admin-orders';
import { AuthService } from '../core/auth.service';

describe('Gestión de pedidos', () => {
  let previousToken: string | null, previousExpiry: string | null;
  beforeEach(async () => {
    previousToken=localStorage.getItem('amas_admin_token'); previousExpiry=localStorage.getItem('amas_admin_expires_at');
    localStorage.setItem('amas_admin_token','e30.' + btoa(JSON.stringify({permission:['admin.full_access']})).replace(/=/g,'') + '.test');
    localStorage.setItem('amas_admin_expires_at',new Date(Date.now()+60000).toISOString());
    await TestBed.configureTestingModule({imports:[AdminOrders],providers:[provideZonelessChangeDetection(),provideHttpClient(withXhr()),provideHttpClientTesting(),provideRouter([])]}).compileComponents();
  });
  afterEach(() => { TestBed.inject(HttpTestingController).verify({ignoreCancelled:true}); TestBed.inject(AuthService).ngOnDestroy();
    if(previousToken===null)localStorage.removeItem('amas_admin_token');else localStorage.setItem('amas_admin_token',previousToken);
    if(previousExpiry===null)localStorage.removeItem('amas_admin_expires_at');else localStorage.setItem('amas_admin_expires_at',previousExpiry);
  });
  it('hides delivery counts when requests fail rather than showing zero data', () => {
    const fixture=TestBed.createComponent(AdminOrders); fixture.detectChanges();
    const http=TestBed.inject(HttpTestingController);
    http.expectOne(r=>r.url.endsWith('/orders')).flush({error:'API anterior'}, {status:404,statusText:'Not Found'});
    fixture.detectChanges();
    expect(fixture.componentInstance.loaded).toBeFalse();
    expect((fixture.nativeElement as HTMLElement).querySelector('.dateMetrics')).toBeNull();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('API anterior');
  });
  it('keeps custom lines out of stock impact and sends authenticated drafts', () => {
    const fixture=TestBed.createComponent(AdminOrders); fixture.detectChanges(); const c=fixture.componentInstance;
    const http=TestBed.inject(HttpTestingController);
    http.expectOne(r=>r.url.endsWith('/orders')).flush({succeeded:true,data:[],error:null});
    http.expectOne(r=>r.url.endsWith('/customers')).flush({succeeded:true,data:[{id:'customer',fullName:'Ana',phone:'123',email:null}],error:null});
    http.expectOne(r=>r.url.endsWith('/inventory/items')).flush({succeeded:true,data:[{id:'item',name:'Camiseta',sku:'C1',unit:'unidad',currentStock:8,isActive:true}],error:null});
    c.users=[{id:'u1',fullName:'Ana Operaria',email:'ana@example.invalid',isActive:true,roles:[]}];
    c.openNew(); c.draft.customerId='customer'; c.draft.assignedUserId='u1'; c.selectedItemId='item'; c.addItem(); c.draft.lines[0].quantity=2; c.draft.lines[0].unitPrice=45000;
    c.addCustom(); c.draft.lines[1].description='Diseño'; c.draft.lines[1].unitPrice=25000;
    expect(c.total).toBe(115000); expect(c.requestedQuantity('item')).toBe(2);
    c.saveDraft(); const save=http.expectOne(r=>r.method==='POST' && r.url.endsWith('/orders'));
    expect(save.request.headers.get('Authorization')).toContain('Bearer ');
    expect(save.request.body.lines[1].inventoryItemId).toBeNull();
    expect(save.request.body.assignedUserId).toBe('u1');
    save.flush({succeeded:true,data:{...save.request.body,status:'Draft',total:115000,history:[]},error:null});
    for(const path of ['/orders','/customers','/inventory/items']) http.expectOne(r=>r.url.endsWith(path)).flush({succeeded:true,data:[],error:null});
    expect(c.notice).toContain('Borrador guardado');
  });

  it('resolves history actors by name and lists only active assignees', () => {
    const fixture=TestBed.createComponent(AdminOrders); const c=fixture.componentInstance;
    c.users=[{id:'83cfbbe4-01c8-47a2-9994-afc6b2af11d8',fullName:'Ana Operaria',email:'ana@example.invalid',isActive:true,roles:[]},
      {id:'inactive',fullName:'Usuario inactivo',email:'inactive@example.invalid',isActive:false,roles:[]}];
    expect(c.actorLabel('83cfbbe4-01c8-47a2-9994-afc6b2af11d8')).toBe('Ana Operaria');
    expect(c.actorLabel('83cfbbe4-01c8-47a2-9994-afc6b2af11d9')).toBe('Usuario no disponible');
    expect(c.assigneeOptions.map(o=>o.name)).toEqual(['Ana Operaria']);
  });

  it('updates the assignee with the current version and retains the delivery draft', () => {
    const fixture=TestBed.createComponent(AdminOrders); fixture.detectChanges(); const c=fixture.componentInstance;
    const http=TestBed.inject(HttpTestingController);
    for(const path of ['/orders','/customers','/inventory/items']) http.expectOne(r=>r.url.endsWith(path)).flush({succeeded:true,data:[],error:null});
    const order={id:'pedido',customerId:'c',customerName:'Ana',customerPhone:null,customerEmail:null,source:'Manual',deliveryDate:'2026-12-31',notes:null,status:'Draft' as const,total:100,createdAt:'2026-12-27T12:00:00Z',updatedAt:'2026-12-27T12:00:00Z',assignedUserId:null,assignedUserName:null,lines:[],history:[]};
    c.openDetail(order); c.deliveryDateEdit='2027-01-02'; c.assignedUserEdit='u1'; c.saveAssignee(order);
    const req=http.expectOne(r=>r.method==='PUT' && r.url.endsWith('/orders/pedido/assignee'));
    expect(req.request.body).toEqual({assignedUserId:'u1',expectedUpdatedAt:order.updatedAt});
    req.flush({succeeded:true,data:{...order,assignedUserId:'u1',assignedUserName:'Ana Operaria'},error:null});
    http.expectOne(r=>r.url.endsWith('/orders')).flush({succeeded:true,data:[{...order,assignedUserId:'u1',assignedUserName:'Ana Operaria'}],error:null});
    http.expectOne(r=>r.url.endsWith('/customers')).flush({succeeded:true,data:[],error:null});
    http.expectOne(r=>r.url.endsWith('/inventory/items')).flush({succeeded:true,data:[],error:null});
    expect(c.detail?.assignedUserName).toBe('Ana Operaria');
    expect(c.deliveryDateEdit).toBe('2027-01-02');
  });

  it('asks for confirmation and makes no request when the user goes back', async () => {
    const fixture=TestBed.createComponent(AdminOrders); fixture.detectChanges(); const c=fixture.componentInstance;
    const http=TestBed.inject(HttpTestingController);
    for(const path of ['/orders','/customers','/inventory/items']) http.expectOne(r=>r.url.endsWith(path)).flush({succeeded:true,data:[],error:null});
    const order={id:'pedido',customerId:'c',customerName:'Ana',customerPhone:null,customerEmail:null,source:'Manual',deliveryDate:null,notes:null,status:'Draft' as const,total:100,createdAt:'2026-12-27T12:00:00Z',updatedAt:null,lines:[{inventoryItemId:null,description:'Diseño',quantity:1,unitPrice:100}],history:[]};
    c.changeStatus(order,'Confirmed');
    expect(c.confirmation?.message).toContain('No se descontarán existencias');
    http.expectNone(r=>r.method==='POST');
    fixture.changeDetectorRef.markForCheck(); await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alertdialog"]')?.textContent).toContain('¿Confirmar este pedido?');
    c.dismissConfirmation();
    http.expectNone(r=>r.method==='POST');
    expect(c.confirmation).toBeNull();
  });

  it('updates a status only after confirmation and preserves the inventory decision', () => {
    const fixture=TestBed.createComponent(AdminOrders); fixture.detectChanges(); const c=fixture.componentInstance;
    const http=TestBed.inject(HttpTestingController);
    for(const path of ['/orders','/customers','/inventory/items']) http.expectOne(r=>r.url.endsWith(path)).flush({succeeded:true,data:[],error:null});
    const order={id:'pedido',customerId:'c',customerName:'Ana',customerPhone:null,customerEmail:null,source:'Manual',deliveryDate:null,notes:null,status:'Confirmed' as const,total:100,createdAt:'2026-12-27T12:00:00Z',updatedAt:'2026-12-27T12:00:00Z',lines:[{inventoryItemId:'articulo',description:'Camiseta',quantity:1,unitPrice:100}],history:[]};
    c.changeStatus(order,'Cancelled',false);
    expect(c.confirmation?.message).toContain('no se reintegrarán existencias');
    http.expectNone(r=>r.method==='POST');
    c.acceptConfirmation();
    const request=http.expectOne(r=>r.method==='POST' && r.url.endsWith('/orders/pedido/status'));
    expect(request.request.body.restoreStock).toBeFalse();
    expect(request.request.body.expectedUpdatedAt).toBe(order.updatedAt);
    request.flush({succeeded:true,data:{...order,status:'Cancelled'},error:null});
    for(const path of ['/orders','/customers','/inventory/items']) http.expectOne(r=>r.url.endsWith(path)).flush({succeeded:true,data:[],error:null});
    expect(c.notice).toContain('cancelado');
  });

  it('keeps an open draft when closing confirmation is dismissed', () => {
    const fixture=TestBed.createComponent(AdminOrders); fixture.detectChanges(); const c=fixture.componentInstance;
    const http=TestBed.inject(HttpTestingController);
    for(const path of ['/orders','/customers','/inventory/items']) http.expectOne(r=>r.url.endsWith(path)).flush({succeeded:true,data:[],error:null});
    c.openNew(); c.draft.notes='Cambios pendientes'; c.closeModal();
    expect(c.confirmation?.title).toBe('¿Cerrar el formulario?');
    c.dismissConfirmation();
    expect(c.modalOpen).toBeTrue();
    expect(c.draft.notes).toBe('Cambios pendientes');
  });

  it('closes an unchanged order using both close buttons without an extra confirmation', async () => {
    const fixture=TestBed.createComponent(AdminOrders); fixture.detectChanges();
    const http=TestBed.inject(HttpTestingController);
    for(const path of ['/orders','/customers','/inventory/items']) http.expectOne(r=>r.url.endsWith(path)).flush({succeeded:true,data:[],error:null});
    await fixture.whenStable();
    const view=fixture.nativeElement as HTMLElement;
    const open=() => Array.from(view.querySelectorAll('button')).find(b=>b.textContent?.includes('+ Nuevo pedido'))!;
    open().click(); await fixture.whenStable();
    (view.querySelector('[aria-label="Cerrar pedido"]') as HTMLButtonElement).click(); await fixture.whenStable();
    expect(view.querySelector('[aria-labelledby="new-order-title"]')).toBeNull();
    expect(view.querySelector('[role="alertdialog"]')).toBeNull();
    open().click(); await fixture.whenStable();
    const footer=view.querySelector('.ordersDialog .dialogFooter')!;
    (Array.from(footer.querySelectorAll('button')).find(b=>b.textContent?.trim()==='Cerrar') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(view.querySelector('[aria-labelledby="new-order-title"]')).toBeNull();
    http.expectNone(r=>r.method !== 'GET');
  });

  it('protects unsaved order and customer fields while letting users close them', () => {
    const fixture=TestBed.createComponent(AdminOrders); fixture.detectChanges(); const c=fixture.componentInstance;
    const http=TestBed.inject(HttpTestingController);
    for(const path of ['/orders','/customers','/inventory/items']) http.expectOne(r=>r.url.endsWith(path)).flush({succeeded:true,data:[],error:null});
    c.openNew(); c.newCustomer(); c.customerForm.fullName='Cambio sin guardar';
    c.closeCustomerEditor();
    expect(c.confirmation?.title).toBe('¿Cerrar los datos del cliente?');
    c.dismissConfirmation();
    expect(c.customerEditorOpen).toBeTrue();
    expect(c.customerForm.fullName).toBe('Cambio sin guardar');
    c.closeCustomerEditor(); c.acceptConfirmation();
    expect(c.customerEditorOpen).toBeFalse();
    c.draft.notes='Pedido sin guardar'; c.closeModal();
    expect(c.confirmation?.title).toBe('¿Cerrar el formulario?');
    c.acceptConfirmation();
    expect(c.modalOpen).toBeFalse();
    http.expectNone(r=>r.method !== 'GET');
  });

  it('asks before discarding an unsaved delivery date in the detail', () => {
    const fixture=TestBed.createComponent(AdminOrders); fixture.detectChanges(); const c=fixture.componentInstance;
    const http=TestBed.inject(HttpTestingController);
    for(const path of ['/orders','/customers','/inventory/items']) http.expectOne(r=>r.url.endsWith(path)).flush({succeeded:true,data:[],error:null});
    const order={id:'pedido',customerId:'c',customerName:'Ana',customerPhone:null,customerEmail:null,source:'Manual',deliveryDate:'2026-12-31',notes:null,status:'Draft' as const,total:100,createdAt:'2026-12-27T12:00:00Z',updatedAt:null,lines:[],history:[]};
    c.openDetail(order); c.deliveryDateEdit='2027-01-02'; c.closeDetail();
    expect(c.confirmation?.message).toContain('no se han guardado');
    c.dismissConfirmation();
    expect(c.detail).not.toBeNull();
    expect(c.deliveryDateEdit).toBe('2027-01-02');
    c.closeDetail(); c.acceptConfirmation();
    expect(c.detail).toBeNull();
    http.expectNone(r=>r.method !== 'GET');
  });
});
