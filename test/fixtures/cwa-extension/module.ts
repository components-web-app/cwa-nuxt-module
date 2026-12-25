import { createResolver, defineNuxtModule } from '@nuxt/kit'

export default defineNuxtModule({
  meta: { name: 'cwa-fixture-extension' },
  setup(_options, nuxt) {
    const { resolve } = createResolver(import.meta.url)

    nuxt.hook('cwa:build:extend', (register) => {
      register({
        name: 'cwa-fixture-extension',
        prefix: 'Fixture',
        label: 'Ecommerce',
        description: 'Orders and reports',
        icon: 'lucide:shopping-cart',
        dir: resolve('./cwa'),
        adminPages: [
          { path: 'orders', label: 'Orders', group: 'Sales', position: 1, file: resolve('./admin/orders.vue'), item: resolve('./admin/order.vue') },
          { path: 'delivery', label: 'Delivery', group: 'Sales', position: 2, file: resolve('./admin/delivery.vue'), item: resolve('./admin/delivery-method.vue') },
          { path: 'reports', label: 'Reports', file: resolve('./admin/reports.vue'), role: 'ROLE_FIXTURE_REPORTS' },
        ],
        counts: resolve('./admin/counts.ts'),
        pageDataTabs: [
          { key: 'formats', label: 'Formats and prices', file: resolve('./admin/formats.vue'), forTypesWithProperty: 'variants' },
        ],
        pageDataLists: [
          { path: 'products', label: 'Products', group: 'Catalogue', position: 3, forTypesWithProperty: 'variants', noun: { singular: 'product', plural: 'products' }, columns: [{ label: 'From', file: resolve('./admin/from-price.vue') }] },
        ],
        pageCache: { '/fixture-basket': false, '/fixture-account/**': false },
      })
    })
  },
})
