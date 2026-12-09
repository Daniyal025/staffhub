import type { TicketCategoryRow } from './helpdesk.repository';

export interface TicketCategoryView {
  id: string;
  name: string;
  position: number;
  isActive: boolean;
  createdAt: string;
}

export interface TicketCategoryRef {
  id: string;
  name: string;
}

export function presentCategory(row: TicketCategoryRow): TicketCategoryView {
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

export function presentCategoryRef(row: { id: string; name: string }): TicketCategoryRef {
  return { id: row.id, name: row.name };
}
