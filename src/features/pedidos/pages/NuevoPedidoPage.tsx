import { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Search,
  User,
  ChevronRight,
  CheckCircle2,
  ShoppingCart,
  Calendar,
  MapPin,
  Truck,
  CreditCard,
  Receipt,
  AlertCircle,
  Minus,
  Plus,
  Trash2,
  Edit3,
  FileText,
  Copy,
  RotateCcw,
  X
} from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../core/hooks/useAuth';
import { customerService } from '../../facturacion/services/customer.service';
import { catalogService } from '../../catalogo/services/catalog.service';
import { cobrosService, type PendingInvoice } from '../../cobros/services/cobros.service';
import { orderService } from '../services/order.service';
import type { CustomerAccount, Product, OrderItem, OrderStatus } from '../../../types';
import { Skeleton } from '../../../core/ui/Skeleton';
import { getGeoLocation } from '../../../core/utils/geolocation';
import { formatMoney, getCurrencySymbol } from '../../../core/utils/currency';

type Step = 'cliente' | 'productos' | 'entrega' | 'resumen' | 'success';

interface CartEntry {
  product: Product;
  quantity: number;
  customPrice: number;
}

function getCustomerRealAddress(customer: CustomerAccount | null): string {
  if (!customer) return '';
  const addr = (customer.address ?? '').trim();
  const city = (customer.city ?? '').trim();
  if (addr && city && !addr.toLowerCase().includes(city.toLowerCase())) {
    return `${addr}, ${city}`;
  }
  return addr || city;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function NuevoPedidoPage() {
  const navigate = useNavigate();
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const canEditPrice =
    user?.role === 'vendedor' || user?.role === 'supervisor' || user?.role === 'gerente';
  const queryClienteId = searchParams.get('clienteId');
  const replicateId = searchParams.get('replicateId');
  const isEditing = !!id;
  const [step, setStep] = useState<Step>(isEditing || replicateId ? 'productos' : 'cliente');
  const [loading, setLoading] = useState(true);
  const [queuedOffline, setQueuedOffline] = useState(false);
  const [error, setError] = useState('');
  const [stockWarning, setStockWarning] = useState('');

  // State for Selection & Replication
  const loadedTargetOrderRef = useRef<string | null>(null);
  const productSearchInputRef = useRef<HTMLInputElement>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerAccount | null>(null);
  const [customerInvoices, setCustomerInvoices] = useState<PendingInvoice[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [replicatedOrderNumber, setReplicatedOrderNumber] = useState<string | null>(null);
  const [replicationAlerts, setReplicationAlerts] = useState<string[]>([]);
  const [replicatedPaymentTerm, setReplicatedPaymentTerm] = useState<string>('Contado');
  const [replicatedAddress, setReplicatedAddress] = useState<string>('');
  const [createdOrderNumber, setCreatedOrderNumber] = useState<string | null>(null);
  const [createdOrderStatus, setCreatedOrderStatus] = useState<OrderStatus | null>(null);
  const [orderDraftId, setOrderDraftId] = useState<string>(() => crypto.randomUUID());
  const orderCountry = selectedCustomer?.customerId || user?.country;
  const currencySymbol = getCurrencySymbol(orderCountry);

  // Cart & inline table state
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [priceOverrides, setPriceOverrides] = useState<Record<string, number>>({});
  const [priceInputs, setPriceInputs] = useState<Record<string, string>>({});

  const [deliveryData, setDeliveryData] = useState({
    date: getLocalTodayIso(),
    addressCode: '',
    address: '',
    deliveryType: 'Vehículo Propio' as 'Vehículo Propio' | 'Encomienda',
    notes: ''
  });

  // Services State
  const [customers, setCustomers] = useState<CustomerAccount[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [visibleProductLimit, setVisibleProductLimit] = useState(40);

  useEffect(() => {
    setVisibleProductLimit(40);
  }, [searchTerm]);

  const suggestedAddresses = useMemo(() => {
    const list: string[] = [];
    const pushUnique = (val?: string) => {
      const t = (val ?? '').trim();
      if (t && !list.some(x => x.toLowerCase() === t.toLowerCase())) list.push(t);
    };
    pushUnique(replicatedAddress);
    pushUnique(getCustomerRealAddress(selectedCustomer));
    return list;
  }, [selectedCustomer, replicatedAddress]);

  // Regenerar UUID de idempotencia solo cuando cambia el cliente seleccionado (nunca en reintentos del mismo pedido)
  useEffect(() => {
    if (!selectedCustomer) return;
    setOrderDraftId(crypto.randomUUID());
  }, [selectedCustomer?.customerId]);

  // Load customer recent invoices only in Cliente step (avoids slow 20s invoice query during 1-click replication)
  useEffect(() => {
    if (!selectedCustomer) {
      setCustomerInvoices([]);
      return;
    }
    if (step !== 'cliente') return;
    let active = true;
    setLoadingInvoices(true);
    cobrosService.getPendingInvoices(selectedCustomer.customerId)
      .then(list => {
        if (active) setCustomerInvoices(list.slice(0, 3));
      })
      .catch(() => {
        if (active) setCustomerInvoices([]);
      })
      .finally(() => {
        if (active) setLoadingInvoices(false);
      });
    return () => { active = false; };
  }, [selectedCustomer, step]);

  // Precargar dirección real del cliente solo cuando cambia el cliente seleccionado (permite borrar/editar libremente)
  useEffect(() => {
    if (!selectedCustomer) return;
    const realAddr = getCustomerRealAddress(selectedCustomer);
    setDeliveryData(prev => {
      if (prev.address.trim() || !realAddr) return prev;
      return {
        ...prev,
        addressCode: 'PRINCIPAL',
        address: realAddr
      };
    });
  }, [selectedCustomer]);

  // Carga única al abrir en modo Edición o Replicación (no sobrescribe cambios al avanzar de paso)
  useEffect(() => {
    const targetOrderId = id || replicateId;
    if (!targetOrderId) {
      loadedTargetOrderRef.current = null;
      return;
    }
    if (loadedTargetOrderRef.current === targetOrderId) return;

    let mounted = true;
    setLoading(true);
    setError('');
    setReplicationAlerts([]);

    Promise.all([
      customerService.getCustomersList(),
      catalogService.getProducts(),
      orderService.getOrderById(targetOrderId)
    ]).then(async ([customersData, productsData, orderData]) => {
      if (!mounted) return;

      let resolvedCustomers = [...customersData];
      let cust = resolvedCustomers.find(
        c => c.customerId.toLowerCase() === orderData.customerId.toLowerCase()
      );
      if (!cust && orderData.customerId) {
        const fetchedCust = await customerService.getCustomerByCode(orderData.customerId);
        if (!mounted) return;
        if (fetchedCust) {
          cust = fetchedCust;
          resolvedCustomers = [fetchedCust, ...resolvedCustomers];
        }
      }

      // Buscar individualmente cualquier SKU del pedido que no viniera en los primeros 500 productos
      const missingSkus = Array.from(
        new Set(
          orderData.items
            .map(item => (item.sku || item.productId || '').trim())
            .filter(sku => sku && !productsData.some(p => p.sku.toLowerCase() === sku.toLowerCase() || p.id.toLowerCase() === sku.toLowerCase()))
        )
      );

      let resolvedProducts = [...productsData];
      if (missingSkus.length > 0) {
        const extraResults = await Promise.allSettled(
          missingSkus.map(sku => catalogService.getProductBySku(sku))
        );
        if (!mounted) return;
        extraResults.forEach(res => {
          if (res.status === 'fulfilled' && res.value) {
            const p = res.value;
            if (!resolvedProducts.some(existing => existing.id === p.id)) {
              resolvedProducts.push(p);
            }
          }
        });
      }

      const alerts: string[] = [];
      const cartItems: CartEntry[] = [];
      const loadedOverrides: Record<string, number> = {};

      orderData.items.forEach(item => {
        const targetSku = (item.sku || item.productId || '').trim().toLowerCase();
        const targetWh = (item.warehouse || '').trim().toLowerCase();

        const prod =
          resolvedProducts.find(
            p =>
              (p.sku.toLowerCase() === targetSku || p.id.toLowerCase() === targetSku) &&
              (!targetWh || p.warehouse.toLowerCase() === targetWh)
          ) ||
          resolvedProducts.find(
            p => p.sku.toLowerCase() === targetSku || p.id.toLowerCase() === targetSku
          );

        if (!prod) {
          alerts.push(`Omitido (no disponible en catálogo vigente): ${item.sku || item.productId} - ${item.productName}`);
          return;
        }
        if (prod.stock <= 0) {
          alerts.push(`Omitido (sin existencia en bodega): ${prod.sku} - ${prod.name}`);
          return;
        }

        let validQty = item.quantity;
        if (validQty > prod.stock) {
          alerts.push(`Cantidad ajustada en ${prod.sku} (${prod.name}): de ${item.quantity} a ${prod.stock} disponibles.`);
          validQty = prod.stock;
        }

        const effectivePrice =
          isEditing && item.unitPrice > 0 ? Math.round(item.unitPrice * 100) / 100 : prod.price;

        if (isEditing && item.unitPrice > 0 && Math.abs(effectivePrice - prod.price) > 0.004) {
          loadedOverrides[prod.id] = effectivePrice;
        } else if (!isEditing && Math.abs(prod.price - item.unitPrice) > 0.009) {
          alerts.push(`Precio base actualizado en ${prod.sku}: ${getCurrencySymbol(orderData.customerId)}${item.unitPrice.toFixed(2)} → ${getCurrencySymbol(orderData.customerId)}${prod.price.toFixed(2)}`);
        }

        if (validQty > 0) {
          cartItems.push({
            product: prod,
            quantity: validQty,
            customPrice: effectivePrice
          });
        }
      });

      const rawObs = (orderData.observations || '')
        .replace(/\[Modo de Entrega:[^\]]*\]\s*/gi, '')
        .replace(/\[Replicado de pedido[^\]]*\]\s*/gi, '')
        .trim();

      const addrFallback = getCustomerRealAddress(cust ?? null);
      const cleanDeliveryAddr = (orderData.deliveryAddress || '').trim() || addrFallback;

      setCustomers(resolvedCustomers);
      setProducts(resolvedProducts);
      if (cust) setSelectedCustomer(cust);
      setCart(cartItems);
      setPriceOverrides(loadedOverrides);
      setPriceInputs({});
      setReplicationAlerts(alerts);
      setReplicatedOrderNumber(replicateId ? orderData.orderNumber : null);
      setReplicatedPaymentTerm(orderData.paymentTerm || cust?.paymentTerm || 'Contado');
      setReplicatedAddress(cleanDeliveryAddr);

      setDeliveryData({
        date: replicateId
          ? getLocalTodayIso()
          : (orderData.deliveryDate ? orderData.deliveryDate.split('T')[0] : getLocalTodayIso()),
        addressCode: cleanDeliveryAddr && addrFallback && cleanDeliveryAddr !== addrFallback ? 'PREV' : 'PRINCIPAL',
        address: cleanDeliveryAddr,
        deliveryType: orderData.observations?.includes('Encomienda') ? 'Encomienda' : 'Vehículo Propio',
        notes: replicateId ? `[Replicado de pedido ${orderData.orderNumber}]${rawObs ? ` ${rawObs}` : ''}` : rawObs
      });

      loadedTargetOrderRef.current = targetOrderId;
      setStep('productos');
      setLoading(false);
    }).catch(e => {
      if (mounted) {
        loadedTargetOrderRef.current = null;
        setError(e instanceof Error ? e.message : 'No fue posible cargar el pedido para replicar.');
        setLoading(false);
      }
    });

    return () => { mounted = false; };
  }, [id, replicateId, isEditing]);

  // Carga normal cuando NO viene ni edición ni replicación
  useEffect(() => {
    if (id || replicateId) return;
    let mounted = true;

    if (customers.length === 0) {
      setLoading(true);
      customerService.getCustomersList().then(data => {
        if (!mounted) return;
        setCustomers(data);
        if (queryClienteId) {
          const matched = data.find(c => c.customerId.toLowerCase() === queryClienteId.toLowerCase());
          if (matched) {
            setSelectedCustomer(matched);
            setStep('productos');
          }
        }
        setLoading(false);
      }).catch(e => {
        if (mounted) {
          setError(e instanceof Error ? e.message : 'No fue posible cargar los clientes.');
          setLoading(false);
        }
      });
    } else if (step === 'productos' && products.length === 0) {
      setLoading(true);
      catalogService.getProducts().then(data => {
        if (mounted) {
          setProducts(data);
          setLoading(false);
        }
      }).catch(e => {
        if (mounted) {
          setError(e instanceof Error ? e.message : 'No fue posible cargar el catálogo.');
          setLoading(false);
        }
      });
    }

    return () => { mounted = false; };
  }, [id, replicateId, step, customers.length, products.length, queryClienteId]);

  // ─── Cart & Table Helpers ────────────────────────────────────────────────

  const getProductQty = (productId: string): number => {
    const found = cart.find(i => i.product.id === productId);
    return found ? found.quantity : 0;
  };

  const getProductUnitPrice = (product: Product): number => {
    const found = cart.find(i => i.product.id === product.id);
    if (found) return found.customPrice;
    const override = priceOverrides[product.id];
    if (override !== undefined && Number.isFinite(override) && override > 0) {
      return override;
    }
    return product.price;
  };

  const handleResetPrice = (product: Product) => {
    setPriceInputs(prev => {
      const next = { ...prev };
      delete next[product.id];
      return next;
    });
    setPriceOverrides(prev => {
      const next = { ...prev };
      delete next[product.id];
      return next;
    });
    setCart(prev =>
      prev.map(i => (i.product.id === product.id ? { ...i, customPrice: product.price } : i))
    );
  };

  const handlePriceInputChange = (product: Product, rawValue: string) => {
    setPriceInputs(prev => ({ ...prev, [product.id]: rawValue }));
    const parsed = Number(rawValue);
    if (rawValue.trim() !== '' && Number.isFinite(parsed) && parsed > 0) {
      const rounded = Math.round(parsed * 100) / 100;
      setPriceOverrides(prev => ({ ...prev, [product.id]: rounded }));
      setCart(prev =>
        prev.map(i => (i.product.id === product.id ? { ...i, customPrice: rounded } : i))
      );
    }
  };

  const handlePriceInputBlur = (product: Product) => {
    const rawValue = priceInputs[product.id];
    if (rawValue === undefined) return;
    const parsed = Number(rawValue);
    if (rawValue.trim() === '' || !Number.isFinite(parsed) || parsed <= 0) {
      handleResetPrice(product);
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    setPriceOverrides(prev => ({ ...prev, [product.id]: rounded }));
    setCart(prev =>
      prev.map(i => (i.product.id === product.id ? { ...i, customPrice: rounded } : i))
    );
    setPriceInputs(prev => {
      const next = { ...prev };
      delete next[product.id];
      return next;
    });
  };

  const handleQuantityChange = (product: Product, nextQtyRaw: number) => {
    setStockWarning('');
    const maxStock = product.stock > 0 ? product.stock : 0;
    if (nextQtyRaw > maxStock) {
      setStockWarning(`Existencia máxima disponible para ${product.sku} (${product.name}): ${maxStock} unidades.`);
    }
    const clampedQty = Math.max(0, Math.min(nextQtyRaw, maxStock));
    const unitPrice = getProductUnitPrice(product);

    setCart(prev => {
      if (clampedQty <= 0) {
        return prev.filter(i => i.product.id !== product.id);
      }
      const existing = prev.find(i => i.product.id === product.id);
      if (existing) {
        return prev.map(i =>
          i.product.id === product.id
            ? { ...i, quantity: clampedQty, customPrice: unitPrice }
            : i
        );
      }
      return [...prev, { product, quantity: clampedQty, customPrice: unitPrice }];
    });
  };

  const cartTotal = cart.reduce((sum, item) => sum + item.customPrice * item.quantity, 0);
  const cartTotalUnits = cart.reduce((sum, item) => sum + item.quantity, 0);

  const handleGoToAddProducts = () => {
    setStep('productos');
    setSearchTerm('');
    setTimeout(() => productSearchInputRef.current?.focus(), 120);
  };

  const handleCreateOrder = async () => {
    if (loading || !selectedCustomer || cart.length === 0) return;
    setLoading(true);
    setError('');

    const items: OrderItem[] = cart.map(item => ({
      productId: item.product.sku,
      sku: item.product.sku,
      productName: item.product.name,
      quantity: item.quantity,
      unitPrice: item.customPrice,
      totalPrice: Number((item.customPrice * item.quantity).toFixed(2)),
      warehouse: item.product.warehouse,
      presentation: item.product.presentation
    }));

    const coords = { latitude: undefined as number | undefined, longitude: undefined as number | undefined };
    try {
      const geo = await getGeoLocation(3000);
      coords.latitude = geo.latitude;
      coords.longitude = geo.longitude;
    } catch {
      // No bloquea el pedido si el GPS no está disponible
    }

    const combinedObservations = `[Modo de Entrega: ${deliveryData.deliveryType}]${deliveryData.notes ? ` ${deliveryData.notes}` : ''}`;

    try {
      const payload = {
        id: orderDraftId,
        customerId: selectedCustomer.customerId,
        customerName: selectedCustomer.name,
        paymentTerm: selectedCustomer.paymentTerm || replicatedPaymentTerm || 'Contado',
        items,
        totalAmount: items.reduce((sum, i) => sum + i.totalPrice, 0),
        deliveryDate: deliveryData.date,
        deliveryAddress: deliveryData.address.trim(),
        observations: combinedObservations,
        latitude: coords.latitude,
        longitude: coords.longitude
      };

      const result = isEditing
        ? await orderService.updateOrder(id!, payload)
        : await orderService.createOrder(payload);
      setCreatedOrderNumber(result.orderNumber || null);
      setCreatedOrderStatus(result.status ?? null);
      setQueuedOffline(Boolean(result.queuedOffline));
      setOrderDraftId(crypto.randomUUID());
      setStep('success');
    } catch (e) {
      const status = typeof e === 'object' && e !== null && 'status' in e ? (e as { status?: number }).status : undefined;
      if (status === 409) {
        setError('Este pedido ya fue registrado anteriormente. Revisa el listado de pedidos para evitar duplicados.');
      } else {
        if (status === 400) {
          void catalogService.getProducts(undefined, undefined, { forceRefresh: true }).then(setProducts).catch(() => {});
        }
        setError(e instanceof Error ? e.message : 'No fue posible guardar el pedido. Intente nuevamente.');
      }
    } finally {
      setLoading(false);
    }
  };

  // ─── Sub-Renders ─────────────────────────────────────────────────────────

  const renderClienteStep = () => {
    const filteredCustomers = customers.filter(c =>
      c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.customerId.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.dui.toLowerCase().includes(searchTerm.toLowerCase())
    );

    return (
      <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-right-4 duration-300">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[13px] font-black text-slate-800 dark:text-white uppercase tracking-wider">
              1. Seleccionar Cliente de mi Cartera
            </h3>
            <span className="text-[11px] font-bold text-[#00A9F4]">
              {filteredCustomers.length} clientes asignados
            </span>
          </div>
          <div className="flex items-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3 shadow-sm focus-within:ring-2 focus-within:ring-brand-blue/15 transition-all">
            <Search size={18} className="text-slate-400 mr-2 shrink-0" />
            <input
              type="text"
              placeholder="Buscar cliente por código (SVC/GTC), nombre o DUI..."
              className="w-full text-sm font-bold bg-transparent text-slate-800 dark:text-slate-100 outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {/* Panel informativo del Estado Actual del Cliente seleccionado */}
        {selectedCustomer && (
          <div className="rounded-3xl border-2 border-[#00A9F4]/40 bg-blue-50/40 dark:bg-slate-900 p-5 shadow-md space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/70 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#00A9F4] text-white flex items-center justify-center shrink-0 font-black">
                  <User size={22} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-md bg-[#00A9F4]/15 text-[#00A9F4]">
                      {selectedCustomer.customerId}
                    </span>
                    <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                      ● Estatus Crediticio Informativo (No bloquea pedido)
                    </span>
                  </div>
                  <h4 className="text-base font-black text-slate-800 dark:text-white mt-0.5">
                    {selectedCustomer.name}
                  </h4>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStep('productos');
                  setSearchTerm('');
                }}
                className="bg-[#00A9F4] hover:bg-brand-dark text-white px-5 py-3 rounded-2xl text-xs font-black uppercase tracking-widest shadow-md transition-all flex items-center justify-center gap-2"
              >
                Continuar a Productos <ChevronRight size={16} />
              </button>
            </div>

            {/* Indicadores Financieros: Total Deuda y Saldo Crédito */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 p-3.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <CreditCard size={13} className="text-red-500" /> Total Deuda
                </span>
                <p className="text-lg font-black text-red-600 dark:text-red-400 mt-1">
                  {formatMoney(selectedCustomer.totalDebt, orderCountry)}
                </p>
              </div>
              <div className="rounded-2xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 p-3.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <CheckCircle2 size={13} className="text-emerald-500" /> Crédito Disponible
                </span>
                <p className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-1">
                  {formatMoney(selectedCustomer.availableCredit, orderCountry)}
                </p>
              </div>
              <div className="rounded-2xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 p-3.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Receipt size={13} className="text-[#00A9F4]" /> Límite de Crédito
                </span>
                <p className="text-lg font-black text-slate-800 dark:text-white mt-1">
                  {formatMoney(selectedCustomer.creditLimit || (selectedCustomer.totalDebt + selectedCustomer.availableCredit), orderCountry)}
                </p>
              </div>
            </div>

            {/* Últimas Facturas del Cliente */}
            <div className="rounded-2xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 p-3.5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-300">
                  Últimas Facturas Pendientes
                </span>
                <span className="text-[10px] font-semibold text-slate-400">
                  Ordenadas por fecha reciente
                </span>
              </div>
              {loadingInvoices ? (
                <Skeleton className="h-8 w-full rounded-lg" />
              ) : customerInvoices.length === 0 ? (
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Sin facturas pendientes vencidas registradas para este cliente.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-700 text-xs">
                  {customerInvoices.map(inv => (
                    <div key={inv.id} className="flex items-center justify-between py-1.5">
                      <span className="font-black text-slate-700 dark:text-slate-200">{inv.number}</span>
                      <span className="text-slate-400 font-medium">{inv.date}</span>
                      <span className="font-black text-red-600 dark:text-red-400">
                        Saldo: {currencySymbol}{inv.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          {loading ? (
            Array(4).fill(0).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-3xl" />)
          ) : (
            filteredCustomers.map(c => {
              const isSelected = selectedCustomer?.customerId === c.customerId;
              return (
                <div
                  key={c.customerId}
                  onClick={() => setSelectedCustomer(c)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedCustomer(c);
                    }
                  }}
                  className={`bg-white dark:bg-slate-900 border p-4 rounded-3xl shadow-sm transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer ${
                    isSelected
                      ? 'border-[#00A9F4] ring-2 ring-[#00A9F4]/20'
                      : 'border-slate-100 dark:border-slate-800 hover:border-brand-blue/30'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-300 shrink-0">
                      <User size={22} />
                    </div>
                    <div className="flex flex-col text-left">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-black text-[#00A9F4] uppercase">{c.customerId}</span>
                        {c.dui && <span className="text-[10px] font-bold text-slate-400">· {c.dui}</span>}
                      </div>
                      <span className="text-[14px] font-black text-slate-800 dark:text-white">{c.name}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100 dark:border-slate-800">
                    <div className="text-left sm:text-right">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">Deuda / Saldo Créd.</span>
                      <span className="text-xs font-black text-red-600 dark:text-red-400">
                        {getCurrencySymbol(c.customerId)}{c.totalDebt.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                      <span className="text-xs font-bold text-slate-400"> / </span>
                      <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                        {getCurrencySymbol(c.customerId)}{c.availableCredit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        setSelectedCustomer(c);
                        setStep('productos');
                        setSearchTerm('');
                      }}
                      className="rounded-xl bg-[#00A9F4]/10 hover:bg-[#00A9F4] text-[#00A9F4] hover:text-white px-3.5 py-2 text-xs font-black uppercase tracking-wider transition-colors shrink-0"
                    >
                      Seleccionar
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const renderProductosStep = () => {
    const filteredProducts = products
      .filter(p =>
        p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        p.sku.toLowerCase().includes(searchTerm.toLowerCase())
      )
      .sort((a, b) => {
        const aInCart = getProductQty(a.id) > 0 ? 1 : 0;
        const bInCart = getProductQty(b.id) > 0 ? 1 : 0;
        return bInCart - aInCart;
      });

    const visibleProducts = filteredProducts.slice(0, visibleProductLimit);

    return (
      <div className="flex flex-col gap-5 animate-in fade-in slide-in-from-right-4 duration-300 pb-36">
        {/* Banner de Pedido Replicado */}
        {replicatedOrderNumber && (
          <div className={`rounded-2xl border p-4 text-xs shadow-sm space-y-1.5 ${
            replicationAlerts.length > 0
              ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
              : 'border-sky-200 dark:border-sky-900 bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200'
          }`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-black uppercase tracking-wider flex items-center gap-1.5">
                <Copy size={14} className="text-[#00A9F4]" />
                Replicando pedido #{replicatedOrderNumber}
              </span>
              <span className="font-bold opacity-80">
                {cart.length} {cart.length === 1 ? 'producto cargado' : 'productos cargados'}
              </span>
            </div>
            {replicationAlerts.length === 0 ? (
              <p className="font-medium opacity-90">
                Todos los productos, existencias y precios base vigentes fueron validados desde el catálogo. Puedes ajustar cantidades o continuar.
              </p>
            ) : (
              <ul className="list-disc pl-4 space-y-0.5 font-semibold">
                {replicationAlerts.map((alertMsg, idx) => (
                  <li key={idx}>{alertMsg}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Resumen Crediticio Compacto del Cliente Seleccionado */}
        <div className="bg-slate-50 dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#00A9F4] flex items-center justify-center text-white shrink-0">
              <User size={20} />
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                Cliente: {selectedCustomer?.customerId}
              </span>
              <span className="text-[13px] font-black text-slate-800 dark:text-white">
                {selectedCustomer?.name}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-200 dark:border-slate-800">
            <div>
              <span className="text-[9px] font-bold uppercase text-slate-400 block">Total Deuda</span>
              <strong className="text-red-600 dark:text-red-400">
                {currencySymbol}{(selectedCustomer?.totalDebt ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </strong>
            </div>
            <div>
              <span className="text-[9px] font-bold uppercase text-slate-400 block">Saldo Crédito</span>
              <strong className="text-emerald-600 dark:text-emerald-400">
                {currencySymbol}{(selectedCustomer?.availableCredit ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </strong>
            </div>
            <button
              type="button"
              onClick={() => setStep('cliente')}
              className="text-[11px] font-black text-[#00A9F4] underline ml-auto"
            >
              Cambiar
            </button>
          </div>
        </div>

        {/* Buscador de Productos */}
        <div className="flex flex-col gap-2">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 px-1">
            <h3 className="text-[13px] font-black text-slate-800 dark:text-white uppercase tracking-widest">
              2. Selección de Productos
            </h3>
            <span className="text-[11px] font-bold text-slate-400">
              Valida existencia disponible en catálogo
            </span>
          </div>
          <div className="flex items-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3 shadow-sm focus-within:ring-2 focus-within:ring-brand-blue/15 transition-all">
            <Search size={18} className="text-slate-400 mr-2 shrink-0" />
            <input
              ref={productSearchInputRef}
              type="text"
              placeholder="Buscar por SKU o descripción..."
              className="w-full text-sm font-bold bg-transparent text-slate-800 dark:text-slate-100 outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                aria-label="Limpiar búsqueda"
                className="ml-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        {stockWarning && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-4 py-3 text-xs font-bold text-amber-800 dark:text-amber-300">
            <span className="flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0" /> {stockWarning}
            </span>
            <button type="button" onClick={() => setStockWarning('')} className="underline">OK</button>
          </div>
        )}

        {/* Tarjetas de Productos para Móvil */}
        <div className="sm:hidden flex flex-col gap-3">
          {loading ? (
            Array(4).fill(0).map((_, i) => <Skeleton key={i} className="h-40 w-full rounded-3xl" />)
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-10 text-center text-sm font-semibold text-slate-400 shadow-sm">
              No se encontraron productos para "{searchTerm}".
            </div>
          ) : (
            visibleProducts.map(p => {
              const qty = getProductQty(p.id);
              const unitPrice = getProductUnitPrice(p);
              const subtotal = qty * unitPrice;
              const outOfStock = p.stock <= 0;
              const isPriceModified = Math.abs(unitPrice - p.price) > 0.004;
              const diffPct = p.price > 0 ? ((unitPrice - p.price) / p.price) * 100 : 0;

              return (
                <div
                  key={p.id}
                  className={`rounded-3xl border p-4 shadow-sm transition-colors ${
                    qty > 0
                      ? 'border-[#00A9F4]/50 bg-blue-50/40 dark:bg-sky-950/25'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                      <span className="font-black text-xs text-[#00A9F4] uppercase">{p.sku}</span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">
                        {p.warehouse || 'CENTRAL'}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 inline-flex items-center rounded-lg px-2.5 py-1 text-[11px] font-black ${
                        outOfStock
                          ? 'bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400'
                          : p.stock < 20
                          ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      }`}
                    >
                      {outOfStock ? 'Agotado (0)' : `${p.stock} disp.`}
                    </span>
                  </div>

                  <div className="mt-1.5 font-bold text-sm text-slate-800 dark:text-slate-100 leading-snug">
                    {p.name}
                  </div>
                  <div className="mt-0.5 text-[11px] font-semibold text-slate-400">
                    {p.presentation || 'UNIDAD'} · Precio Base: {currencySymbol}{p.price.toFixed(2)}
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-end justify-between gap-3">
                    <div className="flex flex-col gap-1">
                      {canEditPrice ? (
                        <>
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                            Precio Venta ({currencySymbol})
                          </span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 focus-within:border-[#00A9F4]">
                              <span className="text-[11px] font-bold text-slate-400 mr-1">{currencySymbol}</span>
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                disabled={outOfStock}
                                aria-label={`Precio de venta para ${p.name}`}
                                value={priceInputs[p.id] ?? unitPrice.toFixed(2)}
                                onChange={e => handlePriceInputChange(p, e.target.value)}
                                onBlur={() => handlePriceInputBlur(p)}
                                className="w-20 bg-transparent text-right text-xs font-black text-slate-800 dark:text-slate-100 outline-none disabled:opacity-50"
                              />
                            </div>
                            {isPriceModified && (
                              <div className="inline-flex items-center gap-1">
                                <span
                                  className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                                    diffPct < 0
                                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                      : 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                                  }`}
                                >
                                  {diffPct > 0 ? '+' : ''}
                                  {diffPct.toFixed(1)}%
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleResetPrice(p)}
                                  aria-label={`Restaurar precio base de ${p.name}`}
                                  title="Restaurar precio base"
                                  className="p-1 text-slate-400 hover:text-[#00A9F4] transition-colors"
                                >
                                  <RotateCcw size={13} />
                                </button>
                              </div>
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                            Precio ({currencySymbol})
                          </span>
                          <span className="text-sm font-black text-slate-800 dark:text-slate-100">
                            {currencySymbol}{p.price.toFixed(2)}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                        Cantidad
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Disminuir cantidad de ${p.name}`}
                          disabled={qty <= 0}
                          onClick={() => handleQuantityChange(p, qty - 1)}
                          className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center disabled:opacity-40 hover:border-[#00A9F4]"
                        >
                          <Minus size={14} />
                        </button>
                        <input
                          type="number"
                          min="0"
                          max={p.stock}
                          disabled={outOfStock}
                          aria-label={`Cantidad para ${p.name}`}
                          value={qty}
                          onChange={e => {
                            const val = parseInt(e.target.value, 10);
                            handleQuantityChange(p, Number.isNaN(val) ? 0 : val);
                          }}
                          className="w-14 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-center text-xs font-black text-slate-800 dark:text-slate-100 focus:border-[#00A9F4] outline-none disabled:opacity-50"
                        />
                        <button
                          type="button"
                          aria-label={`Aumentar cantidad de ${p.name}`}
                          disabled={outOfStock || qty >= p.stock}
                          onClick={() => handleQuantityChange(p, qty + 1)}
                          className="w-9 h-9 rounded-lg bg-[#00A9F4] text-white flex items-center justify-center shadow-sm disabled:opacity-40 active:scale-95 transition-all"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {qty > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Subtotal:
                        </span>
                        <span className="text-sm font-black text-[#00A9F4]">
                          {currencySymbol}{subtotal.toFixed(2)}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Quitar ${p.name}`}
                        onClick={() => handleQuantityChange(p, 0)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                      >
                        <Trash2 size={14} />
                        Quitar
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Tabla de Productos con Cantidad y Precio Editable (Escritorio) */}
        <div className="hidden sm:block overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <div className="overflow-x-auto">
            <table className={`w-full ${canEditPrice ? 'min-w-[840px]' : 'min-w-[720px]'} border-collapse text-left text-sm`}>
              <thead className="bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th scope="col" className="px-4 py-3">Código / Bodega</th>
                  <th scope="col" className="px-4 py-3">Producto</th>
                  <th scope="col" className="px-4 py-3 text-center">Existencia</th>
                  <th scope="col" className="px-4 py-3 text-right">Precio Base ({currencySymbol})</th>
                  {canEditPrice && (
                    <th scope="col" className="px-4 py-3 text-right">Precio Venta ({currencySymbol})</th>
                  )}
                  <th scope="col" className="px-4 py-3 text-center">Cantidad</th>
                  <th scope="col" className="px-4 py-3 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading ? (
                  Array(5).fill(0).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={canEditPrice ? 7 : 6} className="px-4 py-3">
                        <Skeleton className="h-10 w-full rounded-xl" />
                      </td>
                    </tr>
                  ))
                ) : filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={canEditPrice ? 7 : 6} className="px-4 py-10 text-center text-sm font-semibold text-slate-400">
                      No se encontraron productos para "{searchTerm}".
                    </td>
                  </tr>
                ) : (
                  visibleProducts.map(p => {
                    const qty = getProductQty(p.id);
                    const unitPrice = getProductUnitPrice(p);
                    const subtotal = qty * unitPrice;
                    const outOfStock = p.stock <= 0;
                    const isPriceModified = Math.abs(unitPrice - p.price) > 0.004;
                    const diffPct = p.price > 0 ? ((unitPrice - p.price) / p.price) * 100 : 0;

                    return (
                      <tr
                        key={p.id}
                        className={`transition-colors ${
                          qty > 0
                            ? 'bg-blue-50/40 dark:bg-sky-950/25'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-black text-xs text-[#00A9F4] uppercase">{p.sku}</div>
                          <div className="text-[10px] font-bold text-slate-400 uppercase">{p.warehouse || 'CENTRAL'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-800 dark:text-slate-100 text-xs sm:text-sm">
                            {p.name}
                          </div>
                          <div className="text-[10px] font-semibold text-slate-400">
                            {p.presentation || 'UNIDAD'}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-center">
                          <span
                            className={`inline-flex items-center rounded-lg px-2.5 py-1 text-[11px] font-black ${
                              outOfStock
                                ? 'bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400'
                                : p.stock < 20
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {outOfStock ? 'Agotado (0)' : `${p.stock} disp.`}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="flex flex-col items-end">
                            <span className="font-black text-xs text-slate-700 dark:text-slate-200">
                              {currencySymbol}{p.price.toFixed(2)}
                            </span>
                            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                              Base
                            </span>
                          </div>
                        </td>
                        {canEditPrice && (
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <div className="flex flex-col items-end gap-1">
                              <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 focus-within:border-[#00A9F4]">
                                <span className="text-[11px] font-bold text-slate-400 mr-1">{currencySymbol}</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  disabled={outOfStock}
                                  aria-label={`Precio de venta para ${p.name}`}
                                  value={priceInputs[p.id] ?? unitPrice.toFixed(2)}
                                  onChange={e => handlePriceInputChange(p, e.target.value)}
                                  onBlur={() => handlePriceInputBlur(p)}
                                  className="w-20 bg-transparent text-right text-xs font-black text-slate-800 dark:text-slate-100 outline-none disabled:opacity-50"
                                />
                              </div>
                              {isPriceModified && (
                                <div className="inline-flex items-center gap-1.5">
                                  <span
                                    className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                                      diffPct < 0
                                        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                        : 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                                    }`}
                                  >
                                    {diffPct > 0 ? '+' : ''}
                                    {diffPct.toFixed(1)}%
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleResetPrice(p)}
                                    aria-label={`Restaurar precio base de ${p.name}`}
                                    title="Restaurar precio base"
                                    className="p-0.5 text-slate-400 hover:text-[#00A9F4] transition-colors"
                                  >
                                    <RotateCcw size={12} />
                                  </button>
                                </div>
                              )}
                            </div>
                          </td>
                        )}
                        <td className="whitespace-nowrap px-4 py-3 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Disminuir cantidad de ${p.name}`}
                              disabled={qty <= 0}
                              onClick={() => handleQuantityChange(p, qty - 1)}
                              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center disabled:opacity-40 hover:border-[#00A9F4]"
                            >
                              <Minus size={14} />
                            </button>
                            <input
                              type="number"
                              min="0"
                              max={p.stock}
                              disabled={outOfStock}
                              aria-label={`Cantidad para ${p.name}`}
                              value={qty}
                              onChange={e => {
                                const val = parseInt(e.target.value, 10);
                                handleQuantityChange(p, Number.isNaN(val) ? 0 : val);
                              }}
                              className="w-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-center text-xs font-black text-slate-800 dark:text-slate-100 focus:border-[#00A9F4] outline-none disabled:opacity-50"
                            />
                            <button
                              type="button"
                              aria-label={`Aumentar cantidad de ${p.name}`}
                              disabled={outOfStock || qty >= p.stock}
                              onClick={() => handleQuantityChange(p, qty + 1)}
                              className="w-8 h-8 rounded-lg bg-[#00A9F4] text-white flex items-center justify-center shadow-sm disabled:opacity-40 active:scale-95 transition-all"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-black text-slate-800 dark:text-white">
                          {qty > 0 ? (
                            <div className="flex items-center justify-end gap-2">
                              <span className="text-[#00A9F4]">{currencySymbol}{subtotal.toFixed(2)}</span>
                              <button
                                type="button"
                                aria-label={`Quitar ${p.name}`}
                                onClick={() => handleQuantityChange(p, 0)}
                                className="text-slate-400 hover:text-red-500"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-400">{currencySymbol}0.00</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {!loading && filteredProducts.length > visibleProducts.length && (
          <button
            type="button"
            onClick={() => setVisibleProductLimit(prev => prev + 50)}
            className="w-full py-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-black uppercase tracking-wider text-[#00A9F4] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
          >
            Mostrar más productos ({filteredProducts.length - visibleProducts.length} restantes)
          </button>
        )}

        {/* Floating Cart Panel */}
        {cart.length > 0 && (
          <div className="fixed bottom-[calc(88px+env(safe-area-inset-bottom))] left-1/2 z-50 w-[94%] max-w-[460px] -translate-x-1/2 rounded-3xl bg-slate-900 border border-slate-800 p-4 text-white shadow-2xl animate-in slide-in-from-bottom-8 lg:bottom-6 lg:left-auto lg:right-8 lg:translate-x-0 lg:max-w-[400px]">
            <div className="flex items-center justify-between mb-3 px-2">
              <div className="flex items-center gap-2">
                <ShoppingCart size={18} className="text-[#00A9F4]" />
                <span className="font-black text-sm">
                  {cart.length} {cart.length === 1 ? 'producto' : 'productos'} ({cartTotalUnits} unid.)
                </span>
              </div>
              <span className="text-lg font-black text-[#00A9F4]">
                {currencySymbol}{cartTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setStep('entrega');
                setSearchTerm('');
              }}
              className="w-full bg-[#00A9F4] py-3.5 rounded-2xl font-black text-sm uppercase tracking-widest shadow-lg active:scale-95 transition-all"
            >
              Continuar a Entrega
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderEntregaStep = () => (
    <div className="flex flex-col gap-6 pb-32 animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="bg-[#00A9F4] rounded-[32px] p-6 text-white shadow-lg relative overflow-hidden">
        <p className="text-[10px] font-bold uppercase tracking-widest text-white/70 mb-1">
          Total del Pedido ({cart.length} líneas · {cartTotalUnits} unidades)
        </p>
        <p className="text-3xl font-black tracking-tighter mb-4">
          {currencySymbol}{cartTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </p>
        <div className="flex items-center gap-2">
          <User size={14} className="text-white/70" />
          <span className="text-sm font-bold">
            {selectedCustomer?.customerId} — {selectedCustomer?.name}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <h3 className="text-[13px] font-black text-slate-800 dark:text-white uppercase tracking-widest px-2 underline decoration-[#00A9F4] decoration-2 underline-offset-4">
          3. Detalles de Entrega y Despacho
        </h3>

        <div className="space-y-4">
          <div className="flex flex-col gap-2">
            <label className="text-[11px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2 ml-2">
              <Calendar size={14} /> Fecha Solicitada de Entrega
            </label>
            <input
              type="date"
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-5 py-4 font-bold text-slate-700 dark:text-slate-100 focus:border-brand-blue outline-none shadow-sm"
              value={deliveryData.date}
              onChange={e => setDeliveryData({ ...deliveryData, date: e.target.value })}
            />
            {deliveryData.date && (
              <p className="text-[11px] font-bold text-[#00A9F4] ml-2">
                📅 Formato de entrega: {new Date(deliveryData.date + 'T12:00:00').toLocaleDateString('es-SV', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
              </p>
            )}
          </div>

          {/* Dirección de Entrega real (editable, sin direcciones inventadas) */}
          <div className="flex flex-col gap-2">
            <label className="text-[11px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2 ml-2">
              <MapPin size={14} /> Dirección de Entrega
            </label>
            <input
              type="text"
              aria-label="Dirección de entrega"
              placeholder="Ingresa la dirección o referencia de entrega..."
              value={deliveryData.address}
              onChange={e =>
                setDeliveryData({
                  ...deliveryData,
                  addressCode: 'PRINCIPAL',
                  address: e.target.value
                })
              }
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-5 py-4 font-bold text-slate-700 dark:text-slate-100 focus:border-brand-blue outline-none shadow-sm"
            />
            {suggestedAddresses.length > 0 && (
              <div className="flex flex-wrap gap-2 px-1">
                {suggestedAddresses.map(addr => (
                  <button
                    key={addr}
                    type="button"
                    onClick={() => setDeliveryData({ ...deliveryData, addressCode: 'PRINCIPAL', address: addr })}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-brand-blue hover:text-brand-blue transition-colors"
                  >
                    Usar: {addr}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Combo Tipo de Entrega: Vehículo Propio / Encomienda */}
          <div className="flex flex-col gap-2">
            <label className="text-[11px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2 ml-2">
              <Truck size={14} /> Tipo de Entrega
            </label>
            <select
              aria-label="Seleccionar tipo de entrega"
              value={deliveryData.deliveryType}
              onChange={e =>
                setDeliveryData({
                  ...deliveryData,
                  deliveryType: e.target.value as 'Vehículo Propio' | 'Encomienda'
                })
              }
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-5 py-4 font-bold text-slate-700 dark:text-slate-100 focus:border-brand-blue outline-none shadow-sm cursor-pointer"
            >
              <option value="Vehículo Propio">Vehículo Propio</option>
              <option value="Encomienda">Encomienda</option>
            </select>
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-[11px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2 ml-2">
              Observaciones
            </label>
            <textarea
              rows={3}
              placeholder="Cualquier instrucción o nota adicional de entrega..."
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-5 py-4 font-bold text-slate-700 dark:text-slate-100 focus:border-brand-blue outline-none shadow-sm resize-none"
              value={deliveryData.notes}
              onChange={e => setDeliveryData({ ...deliveryData, notes: e.target.value })}
            />
          </div>
        </div>

        <div className="bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-500 shrink-0">
            <MapPin size={16} />
          </div>
          <p className="text-[10px] font-bold text-slate-400 leading-tight uppercase tracking-widest">
            La ubicación GPS será capturada automáticamente al finalizar para validar la visita.
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setStep('resumen')}
        disabled={loading || !deliveryData.date || !deliveryData.address.trim()}
        className={`w-full py-4 rounded-2xl font-black text-sm uppercase tracking-widest shadow-lg transition-all flex items-center justify-center gap-2 ${
          loading || !deliveryData.date || !deliveryData.address.trim()
            ? 'bg-slate-200 dark:bg-slate-800 text-slate-400'
            : 'bg-[#00A9F4] text-white hover:bg-brand-dark active:scale-95'
        }`}
      >
        Revisar Resumen del Pedido <ChevronRight size={18} />
      </button>
    </div>
  );

  const renderResumenStep = () => {
    const formattedDate = new Date(deliveryData.date + 'T12:00:00').toLocaleDateString('es-SV', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
    const isGuatemala = selectedCustomer?.customerId?.toUpperCase().startsWith('GT') ?? false;
    const taxRate = isGuatemala ? 0.12 : 0.13;
    const taxPctLabel = isGuatemala ? '12%' : '13%';
    const totalConIva = Number(cartTotal.toFixed(2));
    const subtotalSinIva = Number((totalConIva / (1 + taxRate)).toFixed(2));
    const ivaAmount = Number((totalConIva - subtotalSinIva).toFixed(2));

    const belowBaseCount = cart.filter(
      item => item.customPrice < Number(item.product.price.toFixed(2)) - 0.004
    ).length;
    const aboveBaseCount = cart.filter(
      item => item.customPrice > Number(item.product.price.toFixed(2)) + 0.004
    ).length;

    return (
      <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-right-4 duration-300 pb-32">
        {/* Banner de Resumen */}
        <div className="rounded-[32px] bg-slate-900 border border-slate-800 p-6 text-white shadow-xl relative overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-[#00A9F4]">
              4. Resumen y Confirmación Final
            </span>
            <span className="text-[11px] font-bold text-slate-400">
              {cart.length} {cart.length === 1 ? 'línea' : 'líneas'} · {cartTotalUnits}{' '}
              {cartTotalUnits === 1 ? 'unidad' : 'unidades'}
            </span>
          </div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">
            Total del Pedido (IVA incluido)
          </p>
          <p className="text-3xl sm:text-4xl font-black tracking-tight text-white mb-3">
            {currencySymbol}{totalConIva.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="inline-flex items-center rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-200">
              Sin IVA: {currencySymbol}{subtotalSinIva.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="inline-flex items-center rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-[#00A9F4]">
              IVA ({taxPctLabel}): {currencySymbol}{ivaAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <p className="text-xs text-slate-300 font-medium">
            Revise los datos de entrega y productos antes de enviar el pedido al sistema central.
          </p>
        </div>

        {belowBaseCount > 0 ? (
          <div
            role="status"
            className="flex items-center gap-3 rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs font-bold text-amber-800 dark:text-amber-300"
          >
            <AlertCircle size={16} className="shrink-0" />
            <span>
              Este pedido incluye {belowBaseCount}{' '}
              {belowBaseCount === 1 ? 'producto' : 'productos'} por debajo del precio base y requerirá autorización del Gerente.
            </span>
          </div>
        ) : aboveBaseCount > 0 ? (
          <div
            role="status"
            className="flex items-center gap-3 rounded-2xl border border-sky-200 dark:border-sky-900 bg-sky-50 dark:bg-sky-950/40 px-4 py-3 text-xs font-bold text-sky-800 dark:text-sky-300"
          >
            <AlertCircle size={16} className="shrink-0" />
            <span>
              Este pedido incluye {aboveBaseCount}{' '}
              {aboveBaseCount === 1 ? 'producto con precio ajustado' : 'productos con precio ajustado'} sobre el precio base (aprobación automática, no requiere autorización gerencial).
            </span>
          </div>
        ) : null}

        {/* Datos del Cliente y Entrega */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-400">
              <User size={15} className="text-[#00A9F4]" /> Cliente Seleccionado
            </div>
            <div>
              <span className="text-xs font-black uppercase text-[#00A9F4] bg-[#00A9F4]/10 px-2 py-0.5 rounded-md">
                {selectedCustomer?.customerId}
              </span>
              <h4 className="text-sm font-black text-slate-800 dark:text-white mt-1">
                {selectedCustomer?.name}
              </h4>
              {selectedCustomer?.dui &&
                selectedCustomer.dui.trim().toLowerCase() !==
                  selectedCustomer.customerId.trim().toLowerCase() && (
                  <p className="text-xs font-semibold text-slate-400 mt-0.5">
                    DUI / NIT: {selectedCustomer.dui}
                  </p>
                )}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-400">
              <Truck size={15} className="text-[#00A9F4]" /> Despacho y Entrega
            </div>
            <div className="space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <p><strong className="text-slate-400 uppercase text-[10px]">Fecha:</strong> {formattedDate}</p>
              <p><strong className="text-slate-400 uppercase text-[10px]">Modalidad:</strong> {deliveryData.deliveryType}</p>
              <p className="line-clamp-2"><strong className="text-slate-400 uppercase text-[10px]">Dirección:</strong> {deliveryData.address}</p>
              {deliveryData.notes && (
                <p className="text-slate-400 italic"><strong className="uppercase text-[10px]">Obs:</strong> "{deliveryData.notes}"</p>
              )}
            </div>
          </div>
        </div>

        {/* Tabla de Productos a Confirmar */}
        <div className="overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <div className="p-4 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-2">
              <FileText size={16} className="text-[#00A9F4]" /> Detalle de Productos ({cart.length})
            </h4>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleGoToAddProducts}
                className="min-h-11 rounded-2xl bg-[#00A9F4]/10 border border-[#00A9F4]/30 px-3 py-2.5 text-xs font-black uppercase tracking-wider text-[#00A9F4] hover:bg-[#00A9F4]/20 active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <Plus size={15} /> Agregar
              </button>
              <button
                type="button"
                onClick={() => setStep('productos')}
                className="min-h-11 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 hover:border-[#00A9F4] active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <Edit3 size={14} /> Editar
              </button>
            </div>
          </div>

          {/* Lista compacta móvil (sin corte horizontal) */}
          <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {cart.map((item) => {
              const isPriceModified = Math.abs(item.customPrice - item.product.price) > 0.004;
              const diffPct =
                item.product.price > 0
                  ? ((item.customPrice - item.product.price) / item.product.price) * 100
                  : 0;
              const lineSubtotal = item.customPrice * item.quantity;

              return (
                <div key={item.product.id} className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] font-black uppercase text-[#00A9F4]">
                        {item.product.sku}
                      </span>
                      <span className="text-[11px] font-bold text-slate-400">
                        · {item.quantity} {item.quantity === 1 ? 'unid.' : 'unids.'}
                      </span>
                    </div>
                    <span className="text-sm font-black text-slate-900 dark:text-white shrink-0">
                      {currencySymbol}{lineSubtotal.toFixed(2)}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-snug">
                    {item.product.name}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                    <span className="font-semibold text-slate-400">
                      Base: {currencySymbol}{item.product.price.toFixed(2)}
                    </span>
                    <div className="inline-flex items-center gap-1.5">
                      <span className="font-bold text-slate-600 dark:text-slate-300">
                        Aplicado: {currencySymbol}{item.customPrice.toFixed(2)}
                      </span>
                      {isPriceModified && (
                        <span
                          className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                            diffPct < 0
                              ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                          }`}
                        >
                          {diffPct > 0 ? '+' : ''}
                          {diffPct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tabla completa en tablet/escritorio */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead className="bg-slate-100/70 dark:bg-slate-800/50 text-[10px] font-black uppercase tracking-wider text-slate-400">
                <tr>
                  <th scope="col" className="px-4 py-2.5">Código</th>
                  <th scope="col" className="px-4 py-2.5">Descripción</th>
                  <th scope="col" className="px-4 py-2.5 text-center">Cantidad</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Precio Base ({currencySymbol})</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Precio Aplicado ({currencySymbol})</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Subtotal ({currencySymbol})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cart.map((item) => {
                  const isPriceModified = Math.abs(item.customPrice - item.product.price) > 0.004;
                  const diffPct =
                    item.product.price > 0
                      ? ((item.customPrice - item.product.price) / item.product.price) * 100
                      : 0;

                  return (
                    <tr key={item.product.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-2.5 font-black text-[#00A9F4]">{item.product.sku}</td>
                      <td className="px-4 py-2.5 font-bold text-slate-800 dark:text-white">{item.product.name}</td>
                      <td className="px-4 py-2.5 text-center font-black text-slate-800 dark:text-white">{item.quantity}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-500">
                        {currencySymbol}{item.product.price.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="font-black text-slate-800 dark:text-white">
                            {currencySymbol}{item.customPrice.toFixed(2)}
                          </span>
                          {isPriceModified && (
                            <span
                              className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                                diffPct < 0
                                  ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                  : 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                              }`}
                            >
                              {diffPct > 0 ? '+' : ''}
                              {diffPct.toFixed(1)}%
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-black text-slate-800 dark:text-white">
                        {currencySymbol}{(item.customPrice * item.quantity).toFixed(2)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Desglose Fiscal Tipo Factura */}
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 px-4 py-4 sm:px-6">
            <div className="w-full sm:ml-auto sm:max-w-xs space-y-1.5 text-xs">
              <div className="flex items-center justify-between font-semibold text-slate-500 dark:text-slate-400">
                <span>Subtotal (Sin IVA)</span>
                <span>{currencySymbol}{subtotalSinIva.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              <div className="flex items-center justify-between font-semibold text-slate-500 dark:text-slate-400">
                <span>IVA ({taxPctLabel})</span>
                <span>{currencySymbol}{ivaAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-700 pt-2 text-sm font-black text-slate-900 dark:text-white">
                <span>Total del Pedido (Con IVA)</span>
                <span className="text-[#00A9F4]">
                  {currencySymbol}{totalConIva.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Botones de Acción Solicitados en la Reunión */}
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            type="button"
            onClick={() => setStep('entrega')}
            className="flex-1 py-4 rounded-2xl font-black text-xs uppercase tracking-widest border-2 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all flex items-center justify-center gap-2"
          >
            <ArrowLeft size={16} /> Editar Entrega
          </button>
          <button
            type="button"
            onClick={handleCreateOrder}
            disabled={loading}
            className="flex-1 py-4 rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg bg-[#00A9F4] text-white hover:bg-brand-dark active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {loading ? 'Confirmando...' : (
              <>
                <CheckCircle2 size={16} /> {belowBaseCount > 0 ? 'Enviar a Autorización' : 'Confirmar y Enviar Pedido'}
              </>
            )}
          </button>
        </div>
      </div>
    );
  };

  const renderSuccess = () => {
    const isPendingApproval = createdOrderStatus === 'pending_approval';
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center p-8 animate-in zoom-in-95 duration-500">
        <div
          className={`w-24 h-24 rounded-[40px] flex items-center justify-center mb-8 border shadow-inner ${
            isPendingApproval
              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-500 border-amber-100 dark:border-amber-900'
              : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-500 border-emerald-100 dark:border-emerald-900'
          }`}
        >
          <CheckCircle2 size={48} strokeWidth={2.5} />
        </div>
        {queuedOffline && (
          <div role="status" className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
            Guardado localmente. Se sincronizará automáticamente al recuperar la conexión.
          </div>
        )}
        <h2 className="text-2xl font-black text-slate-800 dark:text-white mb-2">
          {isEditing
            ? '¡Pedido Actualizado!'
            : isPendingApproval
            ? '¡Pedido Enviado a Autorización!'
            : '¡Pedido Confirmado!'}
        </h2>
        {isPendingApproval && (
          <span className="mb-2 inline-flex items-center rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-3 py-1 text-xs font-black text-amber-700 dark:text-amber-300">
            Pendiente de autorización gerencial
          </span>
        )}
        {createdOrderNumber && createdOrderNumber !== 'PENDIENTE' && (
          <span className="mb-3 inline-flex items-center rounded-xl bg-[#00A9F4]/10 border border-[#00A9F4]/30 px-4 py-1.5 text-sm font-black text-[#00A9F4]">
            Pedido Nº {createdOrderNumber}
          </span>
        )}
        <p className="text-sm font-medium text-slate-400 mb-10 leading-relaxed px-4">
          {isEditing
            ? 'Los cambios en el pedido se han guardado exitosamente.'
            : isPendingApproval
            ? 'El pedido incluye productos por debajo del precio base y quedó pendiente de revisión por el Gerente.'
            : 'El pedido ha sido registrado y confirmado exitosamente.'}
        </p>
        <div className="flex flex-col sm:flex-row gap-3 w-full max-w-md justify-center">
          {createdOrderNumber && createdOrderNumber !== 'PENDIENTE' && (
            <button
              type="button"
              onClick={() => navigate(`/app/pedidos/${encodeURIComponent(createdOrderNumber)}`)}
              className="flex-1 bg-[#00A9F4] hover:bg-brand-dark text-white py-4 px-5 rounded-2xl font-black text-[13px] uppercase tracking-widest shadow-xl active:scale-95 transition-all"
            >
              Ver Pedido
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/app/pedidos')}
            className="flex-1 bg-slate-800 dark:bg-slate-700 text-white py-4 px-5 rounded-2xl font-black text-[13px] uppercase tracking-widest shadow-xl active:scale-95 transition-all"
          >
            Gestión de Pedidos
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full min-h-full flex justify-center bg-white dark:bg-slate-950 md:bg-transparent">
      <div className="w-full h-full xl:max-w-5xl flex flex-col relative md:pt-4 md:px-8">
        <svg className="absolute top-0 right-10 w-24 h-32 pointer-events-none opacity-40" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M 0 0 Q 10 60 70 40 Q 90 30 100 40" stroke="#00A9F4" strokeWidth="2.5" strokeDasharray="6 6" fill="none" />
        </svg>

        <div className="px-4 md:px-0 pt-4 pb-3 md:pt-0 md:pb-6 flex items-center justify-between z-20 sticky top-0 md:relative bg-white/95 dark:bg-slate-950/95 md:bg-transparent backdrop-blur-md md:backdrop-blur-none border-b border-slate-100 dark:border-slate-800 md:border-none">
          <div className="flex items-center gap-3">
            {step !== 'success' && (
              <button
                type="button"
                aria-label="Volver"
                onClick={() => {
                  if (step === 'cliente') navigate(-1);
                  else if (step === 'productos') setStep('cliente');
                  else if (step === 'entrega') setStep('productos');
                  else if (step === 'resumen') setStep('entrega');
                }}
                className="-ml-2 min-h-11 min-w-11 rounded-xl p-2 text-slate-400 transition-colors hover:text-brand-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
              >
                <ArrowLeft size={24} aria-hidden="true" />
              </button>
            )}
            <h2 className="font-black text-xl md:text-2xl text-slate-800 dark:text-white tracking-tight uppercase tracking-widest leading-none">
              {isEditing ? 'Editar Pedido' : 'Registrar Pedido'}
            </h2>
          </div>
        </div>

        <main className="flex-1 px-4 py-4 sm:p-6 scrollbar-hide">
          {error && (
            <div className="mb-6 flex items-start justify-between gap-4 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 p-4 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => setError('')} className="shrink-0 rounded-lg px-2 py-1 text-xs font-black uppercase tracking-wide hover:bg-red-100 dark:hover:bg-red-900">
                Cerrar
              </button>
            </div>
          )}
          {step === 'cliente' && renderClienteStep()}
          {step === 'productos' && renderProductosStep()}
          {step === 'entrega' && renderEntregaStep()}
          {step === 'resumen' && renderResumenStep()}
          {step === 'success' && renderSuccess()}
        </main>
      </div>
    </div>
  );
}
