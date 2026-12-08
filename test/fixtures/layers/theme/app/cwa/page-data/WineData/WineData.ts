import { WINE_STYLES } from '~/lists/wine-styles'

export default defineCwaPageData({
  tabs: [{ label: 'Wine', fields: [{ field: 'style', kind: 'segmented', options: WINE_STYLES }] }],
})
