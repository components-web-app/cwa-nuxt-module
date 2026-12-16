<!-- The list of users. -->
<template>
  <div>
    <CwaAdminList
      title="Users"
      fetch-url="/users"
      noun="users"
      create-noun="user"
      :columns="columns"
      :order-options="orderOptions"
      search-label="Search users"
      :search-fields="['emailAddress', 'username']"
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
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import { userRoleLevel } from '#cwa/admin/account/user-roles'
import { definePageMeta } from '#imports'

const columns = [
  { label: 'User' },
  { label: 'Role', width: '8rem' },
  { label: 'Status', width: '11rem' },
  { label: 'Actions', width: '2.5rem', labelHidden: true },
]

const orderOptions = [
  { label: 'Newest first', value: { createdAt: 'desc' } },
  { label: 'Oldest first', value: { createdAt: 'asc' } },
  { label: 'A to Z', value: { username: 'asc' } },
  { label: 'Z to A', value: { username: 'desc' } },
]

definePageMeta({
  name: '_cwa-users-user',
  cwaAdminRole: 'ROLE_USER_ADMIN',
})
</script>
