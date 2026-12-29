import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { ChangeDetectorRef, Component, EventEmitter, Input, OnInit, Output, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin, map } from 'rxjs';
import { SearchableSelect, SearchableOption } from '../components/searchable-select/searchable-select';
import { API_BASE_URL } from '../core/api.config';
import { AdminUser, ApiResponse, InventoryItem } from '../core/api.types';
import { AuthService } from '../core/auth.service';

type Status = 'Draft' | 'Confirmed' | 'InProgress' | 'Ready' | 'Delivered' | 'Cancelled';
type DateFilter = 'all' | 'overdue' | 'today' | 'week' | 'none';
interface Customer { id: string; fullName: string; phone: string | null; email: string | null; }
interface OrderLine { id?: string; inventoryItemId: string | null; description: string; unit?: string | null; quantity: number; unitPrice: number; }
interface History { status: Status; actor: string; note: string | null; createdAt: string; }
interface Order { id: string; customerId: string; customerName: string; customerPhone: string | null; customerEmail: string | null; source: string; deliveryDate: string | null; notes: string | null; status: Status; total: number; createdAt: string; updatedAt: string | null; assignedUserId?: string | null; assignedUserName?: string | null; lines: OrderLine[]; history: History[]; }
interface Draft { id: string; expectedUpdatedAt: string | null; customerId: string | null; source: string; deliveryDate: string; notes: string; assignedUserId: string | null; lines: OrderLine[]; }
type ConfirmationAction = { kind: 'discard' } | { kind: 'close-detail' } | { kind: 'close-customer' } | { kind: 'status'; order: Order; status: Status; restoreStock: boolean | null };
interface Confirmation { title: string; message: string; confirmLabel: string; destructive: boolean; action: ConfirmationAction; }

@Component({ selector: 'app-admin-orders', imports: [CommonModule, FormsModule, SearchableSelect], templateUrl: './admin-orders.html', changeDetection: ChangeDetectionStrategy.Eager,
 styleUrl: './admin-orders.css' })
export class AdminOrders implements OnInit {
  @Input() users: AdminUser[] = [];
  @Output() inventoryChanged = new EventEmitter<void>();
  orders: Order[] = [];
  customers: Customer[] = [];
  items: InventoryItem[] = [];
  loading = false; loaded = false; saving = false; error = ''; notice = ''; showCustomers = false;
  modalOpen = false; customerEditorOpen = false; editingCustomerId: string | null = null; editingOrder = false;
  customerForm = { fullName: '', phone: '', email: '' };
  draft: Draft = this.emptyDraft();
  selectedItemId: string | null = null;
  dateFilter: DateFilter = 'all'; search = ''; statusFilter = 'all';
  detail: Order | null = null; deliveryDateEdit = ''; assignedUserEdit: string | null = null;
  private returnFocus: HTMLElement | null = null;
  private draftSnapshot = '';
  private customerEditorSnapshot = '';
  confirmation: Confirmation | null = null;
  private confirmationReturnFocus: HTMLElement | null = null;
  readonly sources: SearchableOption[] = ['Manual', 'WhatsApp', 'Instagram', 'Telegram', 'Otro'].map(id => ({id, name: id}));
  readonly statusOptions: SearchableOption[] = [{id:'all', name:'Todos los estados'}, ...(['Draft','Confirmed','InProgress','Ready','Delivered','Cancelled'] as Status[]).map(id => ({id, name: this.statusLabel(id)}))];
  readonly filters: { id: DateFilter; label: string }[] = [{id:'all', label:'Todos'}, {id:'overdue',label:'Vencidos'}, {id:'today',label:'Hoy'}, {id:'week',label:'Próximos 7 días'}, {id:'none',label:'Sin fecha'}];
  constructor(private http: HttpClient, private auth: AuthService, private cd: ChangeDetectorRef) {}
  ngOnInit(): void { this.load(); }
  private headers(): HttpHeaders { const token = this.auth.token(); return token ? new HttpHeaders({Authorization: `Bearer ${token}`}) : new HttpHeaders(); }
  private get<T>(path: string) { return this.http.get<ApiResponse<T>>(`${API_BASE_URL}${path}`, {headers:this.headers()}).pipe(map(r => { if (!r.succeeded || r.data == null) throw new Error(r.error || 'No fue posible cargar la información.'); return r.data; })); }
  private request<T>(method: 'POST' | 'PUT', path: string, body: unknown) { return this.http.request<ApiResponse<T>>(method, `${API_BASE_URL}${path}`, {body, headers:this.headers()}).pipe(map(r => { if (!r.succeeded || r.data == null) throw new Error(r.error || 'No fue posible guardar.'); return r.data; })); }
  private fail(e: unknown): void {
    this.saving = false; this.loading = false;
    if (e instanceof HttpErrorResponse) {
      const apiMessage = e.error && typeof e.error === 'object' && typeof e.error.error === 'string' ? e.error.error : '';
      this.error = apiMessage || (e.status === 404 ? 'La API no dispone de esta ruta de pedidos. Verifica que esté actualizada.'
        : e.status === 403 ? 'Tu usuario no tiene permiso para gestionar pedidos.'
        : e.status === 0 ? 'No fue posible conectar con la API. Comprueba que el servicio esté activo.'
        : 'La API no pudo completar la operación. Intenta nuevamente.');
    } else this.error = e instanceof Error ? e.message : 'No fue posible completar la operación.';
    this.cd.markForCheck();
  }
  load(): void {
    this.loading = true; this.error = '';
    forkJoin({orders:this.get<Order[]>('/orders'), customers:this.get<Customer[]>('/customers'), items:this.get<InventoryItem[]>('/inventory/items')}).subscribe({next: result => { this.orders=result.orders; this.customers=result.customers; this.items=result.items; if(this.detail) this.detail=this.orders.find(o => o.id === this.detail!.id) ?? null; this.loaded=true; this.loading=false; this.cd.markForCheck(); }, error:e => this.fail(e)});
  }
  get customerOptions(): SearchableOption[] { return this.customers.map(c => ({id:c.id,name:c.fullName,detail:[c.phone,c.email].filter(Boolean).join(' · ')})); }
  get assigneeOptions(): SearchableOption[] { return this.users.filter(u => u.isActive).map(u => ({id:u.id, name:u.fullName, detail:u.email})); }
  actorLabel(actor: string): string {
    const user = this.users.find(u => u.id.toLowerCase() === actor.toLowerCase());
    if (user) return user.fullName;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actor) ? 'Usuario no disponible' : actor || 'Usuario no disponible';
  }
  get itemOptions(): SearchableOption[] { return this.items.filter(i => i.isActive).map(i => ({id:i.id,name:i.name,detail:`${i.sku} · ${i.currentStock} ${i.unit}`})); }
  get selectedCustomer(): Customer | undefined { return this.customers.find(c => c.id === this.draft.customerId); }
  private today(): string { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
  private daysFromToday(date: string): number { const today=this.today().split('-').map(Number), target=date.split('-').map(Number); return Math.round((Date.UTC(target[0],target[1]-1,target[2])-Date.UTC(today[0],today[1]-1,today[2]))/86400000); }
  isOpen(o: Order): boolean { return o.source !== 'Anterior' && !['Delivered','Cancelled'].includes(o.status); }
  count(filter: DateFilter): number { return this.orders.filter(o => this.matchesDate(o,filter)).length; }
  private matchesDate(o: Order, filter: DateFilter): boolean { if(filter==='all') return true; if(!this.isOpen(o)) return false; if(filter==='none') return !o.deliveryDate; if(!o.deliveryDate) return false; const n=this.daysFromToday(o.deliveryDate); return filter==='overdue' ? n<0 : filter==='today' ? n===0 : n>=1 && n<=7; }
  get visibleOrders(): Order[] { const term=this.search.trim().toLowerCase(); return this.orders.filter(o => this.matchesDate(o,this.dateFilter) && (this.statusFilter==='all' || o.status===this.statusFilter) && (!term || [o.customerName,o.customerPhone,o.source,o.id,...o.lines.map(l=>l.description)].some(s => s?.toLowerCase().includes(term)))).sort((a,b) => (a.deliveryDate ?? '9999').localeCompare(b.deliveryDate ?? '9999')); }
  statusLabel(status: string): string { return ({Draft:'Borrador',Confirmed:'Confirmado',InProgress:'En proceso',Ready:'Listo para entrega',Delivered:'Entregado',Cancelled:'Cancelado',Pending:'Anterior · pendiente'} as Record<string,string>)[status] ?? status; }
  dateLabel(o: Order): string { if(!o.deliveryDate) return ''; const n=this.daysFromToday(o.deliveryDate); return this.isOpen(o) && n<0 ? `Vencido (${Math.abs(n)} d)` : n===0 ? 'Hoy' : n===1 ? 'Mañana' : ''; }
  nextStatus(s: Status, source: string): Status | null { return source === 'Anterior' ? null : ({Draft:'Confirmed',Confirmed:'InProgress',InProgress:'Ready',Ready:'Delivered'} as Partial<Record<Status,Status>>)[s] ?? null; }
  actionLabel(s: Status): string { return ({Draft:'Confirmar',Confirmed:'Iniciar proceso',InProgress:'Marcar listo',Ready:'Marcar entregado'} as Partial<Record<Status,string>>)[s] ?? ''; }
  emptyDraft(): Draft { return {id:crypto.randomUUID(),expectedUpdatedAt:null,customerId:null,source:'Manual',deliveryDate:'',notes:'',assignedUserId:null,lines:[]}; }
  private focusDialog(preserveReturnFocus = false): void { if (!preserveReturnFocus) this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null; setTimeout(() => document.querySelector<HTMLElement>('.ordersDialog .close')?.focus()); }
  private restoreFocus(): void { const target=this.returnFocus; setTimeout(() => target?.isConnected && target.focus()); }
  onDialogKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); if (this.modalOpen) this.closeModal(); else this.closeDetail(); return; }
    this.trapFocus(event);
  }
  onConfirmationKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.dismissConfirmation(); return; }
    this.trapFocus(event);
  }
  private trapFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const dialog=event.currentTarget as HTMLElement;
    const controls=Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')).filter(x=>x.getClientRects().length > 0);
    if (!controls.length) { event.preventDefault(); return; }
    const first=controls[0], last=controls[controls.length-1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  openNew(): void { this.draft=this.emptyDraft(); this.draftSnapshot=JSON.stringify(this.draft); this.editingOrder=false; this.customerEditorOpen=false; this.selectedItemId=null; this.modalOpen=true; this.error=''; this.notice=''; this.focusDialog(); }
  editOrder(o: Order): void { if(o.status!=='Draft' || o.source==='Anterior') return; const fromDetail=!!this.detail; this.draft={id:o.id,expectedUpdatedAt:o.updatedAt,customerId:o.customerId,source:o.source,deliveryDate:o.deliveryDate ?? '',notes:o.notes ?? '',assignedUserId:o.assignedUserId ?? null,lines:o.lines.map(l=>({...l}))}; this.draftSnapshot=JSON.stringify(this.draft); this.editingOrder=true; this.customerEditorOpen=false; this.selectedItemId=null; this.modalOpen=true; this.detail=null; this.error=''; this.notice=''; this.focusDialog(fromDetail); }
  openDetail(o: Order): void { this.detail=o; this.deliveryDateEdit=o.deliveryDate ?? ''; this.assignedUserEdit=o.assignedUserId ?? null; this.error=''; this.notice=''; this.focusDialog(); }
  closeDetail(): void {
    if (this.saving || this.confirmation || !this.detail) return;
    if (this.deliveryDateEdit !== (this.detail.deliveryDate ?? '') || this.assignedUserEdit !== (this.detail.assignedUserId ?? null)) {
      this.openConfirmation({title:'¿Cerrar el detalle?', message:'La fecha o el responsable modificados no se han guardado.', confirmLabel:'Cerrar sin guardar', destructive:true, action:{kind:'close-detail'}});
      return;
    }
    this.detail=null; this.restoreFocus();
  }
  saveDeliveryDate(o: Order): void {
    if(this.saving) return; this.saving=true; this.error='';
    this.request<Order>('PUT',`/orders/${o.id}/delivery-date`,{deliveryDate:this.deliveryDateEdit || null,expectedUpdatedAt:o.updatedAt}).subscribe({next:updated=>{this.detail=updated;this.saving=false;this.notice='Fecha de entrega actualizada.';this.load();this.cd.markForCheck();},error:e=>this.fail(e)});
  }
  saveAssignee(o: Order, clear = false): void {
    if(this.saving) return;
    this.saving=true; this.error=''; this.notice='';
    this.request<Order>('PUT',`/orders/${o.id}/assignee`,{assignedUserId:clear ? null : this.assignedUserEdit,expectedUpdatedAt:o.updatedAt}).subscribe({next:updated=>{this.detail=updated;this.assignedUserEdit=updated.assignedUserId ?? null;this.saving=false;this.notice='Responsable actualizado.';this.load();this.cd.markForCheck();},error:e=>this.fail(e)});
  }
  closeModal(): void {
    if (this.saving || this.confirmation) return;
    const draftChanged = JSON.stringify(this.draft) !== this.draftSnapshot || this.selectedItemId !== null;
    const customerChanged = this.customerEditorOpen && JSON.stringify(this.customerForm) !== this.customerEditorSnapshot;
    if (!draftChanged && !customerChanged) {
      this.modalOpen=false; this.customerEditorOpen=false; this.restoreFocus();
      return;
    }
    this.openConfirmation({ title:'¿Cerrar el formulario?', message:'Los cambios que no hayas guardado se perderán.', confirmLabel:'Cerrar sin guardar', destructive:true, action:{kind:'discard'} });
  }
  private openConfirmation(confirmation: Confirmation): void {
    this.confirmationReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.confirmation = confirmation;
    setTimeout(() => document.querySelector<HTMLElement>('#order-confirm-cancel')?.focus());
  }
  dismissConfirmation(): void {
    this.confirmation = null;
    const target = this.confirmationReturnFocus;
    setTimeout(() => { if (target?.isConnected) target.focus(); });
  }
  acceptConfirmation(): void {
    const confirmation = this.confirmation;
    if (!confirmation || this.saving) return;
    this.confirmation = null;
    if (confirmation.action.kind === 'discard') {
      this.modalOpen = false; this.customerEditorOpen = false; this.restoreFocus();
      return;
    }
    if (confirmation.action.kind === 'close-detail') {
      this.detail=null; this.restoreFocus();
      return;
    }
    if (confirmation.action.kind === 'close-customer') {
      this.customerEditorOpen=false;
      this.restoreCustomerFocus();
      return;
    }
    const { order, status, restoreStock } = confirmation.action;
    const target = this.confirmationReturnFocus;
    setTimeout(() => { if (target?.isConnected) target.focus(); });
    this.performStatusChange(order, status, restoreStock);
  }
  editCustomer(): void { const c=this.selectedCustomer; this.editingCustomerId=c?.id ?? null; this.customerForm={fullName:c?.fullName ?? '',phone:c?.phone ?? '',email:c?.email ?? ''}; this.customerEditorSnapshot=JSON.stringify(this.customerForm); this.customerEditorOpen=true; }
  newCustomer(): void { this.editingCustomerId=null; this.customerForm={fullName:'',phone:'',email:''}; this.customerEditorSnapshot=JSON.stringify(this.customerForm); this.customerEditorOpen=true; }
  manageCustomer(c: Customer): void { this.editingCustomerId=c.id; this.customerForm={fullName:c.fullName,phone:c.phone ?? '',email:c.email ?? ''}; this.customerEditorSnapshot=JSON.stringify(this.customerForm); this.customerEditorOpen=true; this.error=''; }
  closeCustomerEditor(): void {
    if (this.saving || this.confirmation) return;
    if (JSON.stringify(this.customerForm) === this.customerEditorSnapshot) {
      this.customerEditorOpen=false;
      this.restoreCustomerFocus();
      return;
    }
    this.openConfirmation({title:'¿Cerrar los datos del cliente?', message:'Los cambios que no hayas guardado se perderán.', confirmLabel:'Cerrar sin guardar', destructive:true, action:{kind:'close-customer'}});
  }
  private restoreCustomerFocus(): void {
    const selector = this.modalOpen ? '.ordersDialog .customerCreateButton' : '.ordersPage .customerCreateButton';
    setTimeout(() => document.querySelector<HTMLElement>(selector)?.focus());
  }
  saveCustomer(): void {
    if(this.saving) return; this.saving=true; this.error=''; const id=this.editingCustomerId;
    this.request<Customer>(id ? 'PUT':'POST',id ? `/customers/${id}`:'/customers',this.customerForm).subscribe({next:c=>{ this.customers=[...this.customers.filter(x=>x.id!==c.id),c].sort((a,b)=>a.fullName.localeCompare(b.fullName)); this.draft.customerId=c.id; this.customerEditorOpen=false; this.saving=false; this.notice='Cliente guardado.'; this.cd.markForCheck(); },error:e=>this.fail(e)});
  }
  addItem(): void { const item=this.items.find(x=>x.id===this.selectedItemId); if(!item) return; const existing=this.draft.lines.find(l=>l.inventoryItemId===item.id); if(existing) existing.quantity++; else this.draft.lines.push({inventoryItemId:item.id,description:item.name,unit:item.unit,quantity:1,unitPrice:0}); this.selectedItemId=null; }
  addCustom(): void { this.draft.lines.push({inventoryItemId:null,description:'',quantity:1,unitPrice:0}); }
  removeLine(index: number): void { this.draft.lines.splice(index,1); }
  get total(): number { return this.draft.lines.reduce((sum,line)=>sum+(Number(line.quantity)||0)*(Number(line.unitPrice)||0),0); }
  stock(itemId: string | null): InventoryItem | undefined { return this.items.find(i=>i.id===itemId); }
  requestedQuantity(itemId: string): number { return this.draft.lines.filter(l=>l.inventoryItemId===itemId).reduce((sum,l)=>sum+(Number(l.quantity)||0),0); }
  saveDraft(): void {
    if(this.saving) return;
    if(!this.draft.customerId || !this.draft.lines.length || this.draft.lines.some(l=>!l.description.trim() || !(l.quantity>0) || l.unitPrice<0 || !Number.isFinite(Number(l.unitPrice)))) { this.error='Selecciona un cliente y agrega al menos un concepto válido con cantidad y precio.'; return; }
    this.saving=true; this.error=''; const payload={...this.draft,deliveryDate:this.draft.deliveryDate || null};
    this.request<Order>(this.editingOrder?'PUT':'POST',this.editingOrder?`/orders/${this.draft.id}`:'/orders',payload).subscribe({next:o=>{this.modalOpen=false;this.saving=false;this.notice='Borrador guardado. Confírmalo cuando esté listo para descontar inventario.';this.load();this.detail=o;this.deliveryDateEdit=o.deliveryDate ?? '';this.assignedUserEdit=o.assignedUserId ?? null;setTimeout(() => document.querySelector<HTMLElement>('.ordersDialog .close')?.focus());this.cd.markForCheck();},error:e=>this.fail(e)});
  }
  changeStatus(o: Order, status: Status, restoreStock: boolean | null = null): void {
    if(this.saving || this.confirmation) return;
    const tracked = o.lines.some(line => line.inventoryItemId !== null);
    let title = `¿Marcar como ${this.statusLabel(status).toLowerCase()}?`;
    let message = 'Se actualizará el estado del pedido. Esta acción no modifica el inventario.';
    let confirmLabel = 'Actualizar estado';
    if (status === 'Confirmed') {
      title = '¿Confirmar este pedido?'; confirmLabel = 'Confirmar pedido';
      message = tracked ? 'Se descontarán del inventario los artículos vinculados. Las existencias se comprobarán antes de confirmar.'
        : 'Este pedido no tiene artículos vinculados al inventario. No se descontarán existencias.';
    } else if (status === 'Cancelled') {
      title = o.status === 'Draft' ? '¿Cancelar este borrador?' : '¿Cancelar este pedido?';
      confirmLabel = o.status === 'Draft' ? 'Cancelar borrador' : 'Cancelar pedido';
      message = o.status === 'Draft' ? 'El borrador quedará cancelado. No se modificará el inventario.'
        : restoreStock === true && tracked ? 'Se reintegrarán al inventario los artículos vinculados. Comprueba que estén disponibles para volver a utilizarse.'
        : restoreStock === true ? 'Este pedido no tiene artículos vinculados al inventario. No hay existencias que reintegrar.'
        : 'El pedido quedará cancelado y no se reintegrarán existencias.';
    }
    this.openConfirmation({ title, message, confirmLabel, destructive:status === 'Cancelled', action:{kind:'status',order:o,status,restoreStock} });
  }
  private performStatusChange(o: Order, status: Status, restoreStock: boolean | null): void {
    this.saving=true; this.error='';
    this.notice='';
    this.request<Order>('POST',`/orders/${o.id}/status`,{status,note:null,restoreStock,expectedUpdatedAt:o.updatedAt}).subscribe({next:updated=>{this.saving=false;this.notice=`Pedido ${this.statusLabel(updated.status).toLowerCase()}.`;this.inventoryChanged.emit();this.load();this.cd.markForCheck();},error:e=>this.fail(e)});
  }
}
