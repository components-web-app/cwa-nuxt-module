import { apiPrefix } from './api-client.mjs'

export const texts = {
  source: 'Shared source component',
  pageAOther: 'Page A target component',
  pageBOther: 'Page B target component',
  third: 'Third page component',
}

export const articleTexts = {
  staticPart: 'Article template static component',
  fallback: 'Article template fallback component',
  slotA: 'Article A slot component',
}

export async function seedArticlePages(api, token, { iris }, { slugA = 'article-a' } = {}) {
  const name = key => `e2e-${token}-${key}`
  const paths = { articleA: `/${name(slugA)}`, articleB: `/${name('article-b')}` }

  const components = {}
  for (const [key, text] of Object.entries(articleTexts)) {
    components[key] = (await api.create('/component/html_contents', { html: `<p>${text}</p>`, publishedAt: 'now' }))['@id']
  }

  const template = await api.create('/_/pages', { reference: name('article-template'), title: 'E2E article template', layout: iris.layout, uiComponent: 'CwaPagePrimaryPageTemplate', isTemplate: true })
  const group = await api.create('/_/component_groups', { reference: `primary_${template['@id']}`, location: template['@id'], pages: [template['@id']] })
  const staticPosition = await api.create('/_/component_positions', { componentGroup: group['@id'], component: components.staticPart })
  const slotPosition = await api.create('/_/component_positions', { componentGroup: group['@id'], component: components.fallback, pageDataProperty: 'htmlContent', pageDataClass: 'App\\Entity\\BlogArticleData' })

  const pageData = {}
  const routes = {}
  for (const [key, htmlContent] of [['articleA', components.slotA], ['articleB', null]]) {
    pageData[key] = (await api.create('/page_data/blog_article_datas', { title: `E2E ${key}`, page: template['@id'], htmlContent }))['@id']
    routes[key] = (await api.create('/_/routes', { path: paths[key], name: name(key), pageData: pageData[key] }))['@id']
  }

  for (const [label, key] of [['Article A', 'articleA'], ['Article B', 'articleB']]) {
    const link = await api.create('/component/navigation_links', { label, route: routes[key], publishedAt: 'now' })
    await api.create('/_/component_positions', { componentGroup: iris.topGroup, component: link['@id'] })
  }

  return {
    paths,
    iris: {
      template: template['@id'],
      group: group['@id'],
      staticPosition: staticPosition['@id'],
      slotPosition: slotPosition['@id'],
      articleA: pageData.articleA,
      articleB: pageData.articleB,
      slotA: components.slotA,
      fallback: components.fallback,
    },
  }
}

export async function seedClonePages(api, token) {
  const name = key => `e2e-${token}-${key}`
  const paths = { home: `/${name('home')}`, second: `/${name('second')}`, redirect: `/${name('redirect')}`, third: `/${name('third')}` }

  const layout = await api.create('/_/layouts', { reference: name('layout'), uiComponent: 'CwaLayoutPrimary' })
  const layoutIri = layout['@id']
  const topGroup = await api.create('/_/component_groups', { reference: `top_${layoutIri}`, location: layoutIri, layouts: [layoutIri], allowedComponents: [`${apiPrefix}/component/navigation_links`] })
  const bottomGroup = await api.create('/_/component_groups', { reference: `bottom_${layoutIri}`, location: layoutIri, layouts: [layoutIri], allowedComponents: [`${apiPrefix}/component/navigation_links`] })

  const components = {}
  for (const [key, text] of Object.entries(texts)) {
    components[key] = (await api.create('/component/html_contents', { html: `<p>${text}</p>`, publishedAt: 'now' }))['@id']
  }

  const pageSpecs = [
    ['a', 'home', [['aSource', 'source'], ['aOther', 'pageAOther']]],
    ['b', 'second', [['bSource', 'source'], ['bOther', 'pageBOther']]],
    ['c', 'third', [['cThird', 'third']]],
  ]
  const groups = {}
  const pages = {}
  const positions = {}
  const routes = {}
  for (const [key, routeKey, slots] of pageSpecs) {
    const page = await api.create('/_/pages', { reference: name(`page-${key}`), title: `E2E page ${key}`, layout: layoutIri, uiComponent: 'CwaPagePrimaryPageTemplate', isTemplate: false })
    const group = await api.create('/_/component_groups', { reference: `primary_${page['@id']}`, location: page['@id'], pages: [page['@id']] })
    groups[key] = group['@id']
    pages[key] = page['@id']
    for (const [positionKey, componentKey] of slots) {
      positions[positionKey] = (await api.create('/_/component_positions', { componentGroup: group['@id'], component: components[componentKey] }))['@id']
    }
    routes[routeKey] = (await api.create('/_/routes', { path: paths[routeKey], name: name(routeKey), page: page['@id'] }))['@id']
  }
  routes.redirect = (await api.create('/_/routes', { path: paths.redirect, name: name('redirect'), redirect: routes.second }))['@id']

  for (const [label, routeKey] of [['Home', 'home'], ['Second', 'second'], ['Redirect', 'redirect'], ['Third', 'third']]) {
    const link = await api.create('/component/navigation_links', { label, route: routes[routeKey], publishedAt: 'now' })
    await api.create('/_/component_positions', { componentGroup: topGroup['@id'], component: link['@id'] })
  }

  return {
    paths,
    positions,
    iris: {
      layout: layoutIri,
      topGroup: topGroup['@id'],
      bottomGroup: bottomGroup['@id'],
      source: components.source,
      pageAOther: components.pageAOther,
      pageBOther: components.pageBOther,
      third: components.third,
      pageAGroup: groups.a,
      pageBGroup: groups.b,
      pageCGroup: groups.c,
      pageA: pages.a,
      pageB: pages.b,
    },
  }
}

export const collectionTexts = {
  articleA: 'E2E collection article A',
  articleB: 'E2E collection article B',
}

export async function seedCollection(api, token, { iris }, { source = '/page_data/blog_article_datas' } = {}) {
  const name = key => `e2e-${token}-${key}`
  const template = await api.create('/_/pages', { reference: name('collection-template'), title: 'E2E collection template', layout: iris.layout, uiComponent: 'CwaPagePrimaryPageTemplate', isTemplate: true })
  const articles = {}
  const paths = {}
  for (const [key, title] of Object.entries(collectionTexts)) {
    articles[key] = (await api.create('/page_data/blog_article_datas', { title, page: template['@id'] }))['@id']
    paths[key] = `/${name(`collection-${key}`)}`
    await api.create('/_/routes', { path: paths[key], name: name(`collection-${key}`), pageData: articles[key] })
  }
  const collection = await api.create('/component/collections', { resourceIri: `${apiPrefix}${source}`, perPage: 4 })
  const position = await api.create('/_/component_positions', { componentGroup: iris.pageAGroup, component: collection['@id'] })
  return { collection: collection['@id'], position: position['@id'], articles, paths }
}
