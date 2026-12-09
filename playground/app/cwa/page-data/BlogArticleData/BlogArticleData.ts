import { defineCwaPageData } from '#imports'

export default defineCwaPageData({
  name: 'Blog article',
  pluralName: 'Blog articles',
  properties: {
    image: { label: 'Hero Image' },
    htmlContent: { label: 'Article Body' },
  },
})
