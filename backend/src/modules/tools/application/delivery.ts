// A missing confirmation is deliberately different from an explicit refusal.
// A refused message may be retried. An uncertain one remains blocked.
export type DeliveryState = 'unknown' | 'refused' | 'sent'
export type Reservation =
  | { duplicate: 'sent' | 'unknown' }
  | { finish(state: DeliveryState): void }
export interface DeliveryRepository {
  reserve(id: string): Reservation
}
