const COMPOSABLES: Record<string, { values?: string[], types?: string[] }> = {
  'component/html-content': { values: ['useCwaHtmlContent'] },
  'cwa': { values: ['useCwa'] },
  'cwa-admin-route': { values: ['cwaAdminRoute'] },
  'cwa-collection-pagination': { values: ['useCwaCollectionPagination'], types: ['CwaPaginationProps', 'CwaPaginationEmits'] },
  'cwa-collection-plugin': { values: ['withCollection'] },
  'cwa-collection-resource': { values: ['useCwaCollectionResource'] },
  'cwa-component': { values: ['useCwaComponent'], types: ['CwaResourcePluginContext', 'CwaResourcePlugin'] },
  'cwa-confirm': { values: ['useCwaConfirm'], types: ['CwaConfirmLine', 'CwaConfirmTyped', 'CwaConfirmOptions'] },
  'cwa-file': { types: ['MediaFile', 'CwaFileReturnType'] },
  'cwa-file-field': { values: ['useCwaFileField'], types: ['FileFieldOps'] },
  'cwa-file-plugin': { values: ['withFile'], types: ['FilePluginOps'] },
  'cwa-form': { values: ['useCwaForm'] },
  'cwa-form-collection': { values: ['useCwaFormCollection'] },
  'cwa-form-input': { values: ['useCwaFormInput'] },
  'cwa-form-repeated': { values: ['useCwaFormRepeated'] },
  'cwa-inline-editor': { values: ['useCwaInlineEditor'], types: ['CwaInlineEditorOps'] },
  'cwa-layout': { values: ['useCwaLayout'] },
  'cwa-query-bound-model': { values: ['useCwaQueryBoundModel'] },
  'cwa-realtime': { values: ['useCwaRealtime'], types: ['RealtimeEvents', 'RealtimePeer', 'RealtimeEventHandler', 'RealtimeMessage'] },
  'cwa-remote-change': { values: ['onRemoteChange'], types: ['RemoteChangeEvent', 'RemoteChangeHandler'] },
  'cwa-resource': { values: ['useCwaResource'], types: ['IriProp', 'CwaResourceUtilsOps', 'CwaResourceMeta'] },
  'cwa-resource-endpoint': { values: ['useCwaResourceEndpoint'] },
  'cwa-resource-field-group': { values: ['useCwaResourceFieldGroup'], types: ['CwaResourceFieldGroupOps'] },
  'cwa-resource-manager-tab': { values: ['useCwaResourceManagerTab'], types: ['CwaResourceManagerTabOptions', 'CwaResourceManagerTabMeta'] },
  'cwa-resource-model': { values: ['useCwaResourceModel'], types: ['ResourceModelOps', 'FocusedPeer'] },
  'cwa-resource-upload': { values: ['useCwaResourceUpload'], types: ['CwaResourceUploadOps'] },
  'cwa-toast': { values: ['useCwaToast'], types: ['CwaToastAction', 'CwaToastOptions', 'CwaToastTone'] },
  'define-cwa-config': { values: ['defineCwaConfig'] },
  'define-cwa-page-data': { values: ['defineCwaPageData'] },
  'forgot-password': { values: ['useCwaForgotPassword'] },
  'login': { values: ['useCwaLogin'], types: ['UseCwaLoginOps'] },
  'reset-password': { values: ['useCwaResetPassword'] },
  'useCwaAccount': { values: ['useCwaAccount'] },
  'useCwaChangeEmail': { values: ['useCwaChangeEmail'] },
  'useCwaChangePassword': { values: ['useCwaChangePassword'] },
  'useCwaResourceRoute': { values: ['useCwaResourceRoute'] },
  'useCwaSiteConfig': { values: ['useCwaSiteConfig'] },
  'useCwaResendVerifyEmail': { values: ['useCwaResendVerifyEmail'] },
  'useCwaVerifyEmail': { values: ['useCwaVerifyEmail'] },
}

export function publicImports(resolve: (path: string) => string) {
  return [
    ...Object.entries(COMPOSABLES).flatMap(([file, { values = [], types = [] }]) => {
      const from = resolve(`./runtime/composables/${file}`)
      return [...values.map(name => ({ name, from })), ...types.map(name => ({ name, from, type: true }))]
    }),
    { name: 'useCwaAdminItem', from: resolve('../layer/_composables/useCwaAdminItem') },
  ]
}
