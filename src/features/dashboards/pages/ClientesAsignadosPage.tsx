import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Search, User, MapPin, Phone, ChevronRight, FileText } from 'lucide-react';
import { MobilePage } from '../../../core/layout/MobilePage';
import { Skeleton } from '../../../core/ui/Skeleton';
import { customerService } from '../../facturacion/services/customer.service';
import type { CustomerAccount } from '../../../types';

export default function ClientesAsignadosPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [clientes, setClientes] = useState<CustomerAccount[]>([]);

  useEffect(() => {
    let mounted = true;
    customerService.getCustomersList().then(data => {
      if (mounted) {
        setClientes(data);
        setLoading(false);
      }
    }).catch(() => {
      setLoading(false);
    });
    return () => { mounted = false; };
  }, []);

  const filtered = clientes.filter(c => c.name.toLowerCase().includes(searchTerm.toLowerCase()));

  return (
    <MobilePage>
      <header className="px-6 md:px-0 pt-16 md:pt-0 pb-6 flex items-center gap-4 z-10 relative">
        <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-slate-400 hover:text-[#00A9F4] transition-colors">
          <ArrowLeft size={24} />
        </button>
        <div>
          <h1 className="text-xl md:text-2xl font-black text-slate-800 dark:text-white tracking-tight">Mis Clientes</h1>
          <p className="text-[10px] font-bold text-[#00A9F4] uppercase tracking-widest">Cartera Asignada</p>
        </div>
      </header>

      <div className="px-6 md:px-0 z-10 relative mb-6">
        <div className="flex items-center bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl px-4 py-3 shadow-sm dark:shadow-card-dark focus-within:ring-2 focus-within:ring-brand-blue/15 transition-all">
          <Search size={18} className="text-slate-400 dark:text-slate-500 mr-2" />
          <input 
            type="text" 
            placeholder="Buscar cliente..." 
            className="w-full text-sm font-medium text-slate-700 dark:text-slate-100 bg-transparent outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      <div className="flex flex-col gap-4 px-6 md:px-0 z-10 relative pb-24">
        {loading ? (
          Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-[32px]" />)
        ) : (
          filtered.map((cliente) => (
            <div 
              key={cliente.customerId} 
              className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-6 rounded-[32px] shadow-sm dark:shadow-card-dark hover:border-[#00A9F4]/30 transition-all group cursor-pointer"
              onClick={() => navigate(`/app/pedidos/nuevo?clienteId=${cliente.customerId}`)}
            >
              <div className="flex justify-between items-start">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-400 group-hover:bg-[#00A9F4]/10 group-hover:text-[#00A9F4] transition-colors">
                    <User size={24} />
                  </div>
                  <div>
                    <h3 className="font-black text-slate-800 dark:text-white text-[15px]">{cliente.name}</h3>
                    <div className="flex items-center gap-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      <MapPin size={10} /> Cliente
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-[14px] font-black text-slate-700 dark:text-slate-200">${cliente.totalDebt.toLocaleString()}</p>
                  <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Saldo Actual</p>
                </div>
              </div>
              
              <div className="mt-4 pt-4 border-t border-slate-50 flex justify-between items-center">
                 <div className="flex gap-2">
                    <button className="p-2 bg-slate-50 rounded-xl text-slate-400 hover:text-brand-blue">
                       <Phone size={14} />
                    </button>
                    <button className="p-2 bg-slate-50 rounded-xl text-slate-400 hover:text-brand-blue">
                       <FileText size={14} />
                    </button>
                 </div>
                 <button className="text-[10px] font-black text-brand-blue uppercase flex items-center gap-1">
                    Nuevo Pedido <ChevronRight size={12} />
                 </button>
              </div>
            </div>
          ))
        )}
      </div>

      <svg className="absolute bottom-[5%] right-6 w-2 h-40 pointer-events-none opacity-20" viewBox="0 0 10 100" fill="none">
        <line x1="5" y1="0" x2="5" y2="100" stroke="#00A9F4" strokeWidth="2.5" strokeDasharray="6 6" />
      </svg>
    </MobilePage>
  );
}
