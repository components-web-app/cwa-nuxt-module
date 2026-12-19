<!-- The list of users. -->
<template>
  <div>
    <CwaAdminList
      title="Users"
      fetch-url="/users"
      noun="users"
      create-noun="user"
      :columns="columns"
      :default-order="{ username: 'asc' }"
      search-label="Search users"
      :search-fields="['emailAddress', 'username']"
      :choices="[accountStatusChoice, roleLevelChoice]"
    >
      <template #item="{ data, link }">
        <ListRow
          :to="link"
          actions
          :title="data.username"
          :sub="data.emailAddress"
          :dim="!data.enabled"
        >
          <ListCell>
            {{ userRoleLevel(data.roles).label }}
          </ListCell>
          <ListCell>
            <CwaUiBadge
              v-if="!data.enabled"
              dot
              data-testid="user-disabled"
            >
              Disabled
            </CwaUiBadge>
            <CwaUiBadge
              v-else-if="data.emailAddressVerified === false"
              tone="warning"
              dot
              data-testid="user-unverified"
            >
              Email not verified
            </CwaUiBadge>
            <CwaUiBadge
              v-else
              tone="success"
              dot
              data-testid="user-active"
            >
              Active
            </CwaUiBadge>
          </ListCell>
        </ListRow>
      </template>
    </CwaAdminList>
  </div>
</template>

<script lang="ts" setup>
import CwaAdminList from '#cwa/templates/components/main/admin/List.vue'
import ListRow from '#cwa/templates/components/core/admin/ListRow.vue'
import ListCell from '#cwa/templates/components/core/admin/ListCell.vue'
import { accountStatusChoice, roleLevelChoice } from '#cwa/templates/components/core/admin/list-choices'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import { userRoleLevel } from '#cwa/admin/account/user-roles'
import { definePageMeta } from '#imports'

const columns = [
  { label: 'User', sort: 'username' },
  { label: 'Role' },
  { label: 'Status' },
  { label: 'Actions', labelHidden: true },
]

definePageMeta({
  name: '_cwa-users-user',
  cwaAdminRole: 'ROLE_USER_ADMIN',
})
</script>
