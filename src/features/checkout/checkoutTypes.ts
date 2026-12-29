export type CheckoutAddressMode = 'loading' | 'saved' | 'new'

export interface CheckoutFormValues {
  recipientName: string
  recipientSurname: string
  recipientPhone: string
  country: string
  city: string
  line: string
  postcode: string
}
