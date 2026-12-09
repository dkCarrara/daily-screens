const normalized=value=>String(value||'').trim().toLowerCase();
export const matchesRole=(role,roles)=>Array.isArray(roles)&&!!normalized(role)&&roles.some(r=>typeof r==='string'&&normalized(r)===normalized(role));
export const matchesClient=(item,client)=>!!normalized(client)&&normalized(item.client)===normalized(client);
export function assignedSlug(items,candidate,key){return candidate[key]||items.find(item=>matchesClient(item,candidate.client)&&matchesRole(candidate.role,item.roles))?.slug||null;}
