<script setup lang="ts">
import { CwaUiStat } from '#components'
</script>

<template>
  <ul
    class="kit-stats"
    data-testid="kit-stats"
  >
    <li>
      <CwaUiStat
        label="Revenue"
        value="£1,240"
      />
    </li>
    <li>
      <CwaUiStat
        label="Orders"
        value="86"
        :change="{ text: '12%', direction: 'up', tone: 'good' }"
      />
    </li>
    <li>
      <CwaUiStat
        label="Refunds"
        value="£90"
        :change="{ text: '3', direction: 'up', tone: 'bad' }"
      />
    </li>
    <li>
      <CwaUiStat
        label="Visitors"
        value="1,024"
        :change="{ text: '0%', direction: 'flat', tone: 'neutral' }"
      />
    </li>
    <li>
      <CwaUiStat
        label="Average order"
        value="£14.42"
        :change="{ text: '£1.10', direction: 'down', tone: 'bad' }"
        caption="vs previous 30 days"
      />
    </li>
    <li>
      <CwaUiStat
        label="Pending orders"
        value="7"
        :change="{ text: '2', direction: 'down', tone: 'good' }"
        caption="vs previous 30 days"
        :to="{ hash: '#kit-stat' }"
      />
    </li>
    <li>
      <CwaUiStat
        label="Subscribers"
        value=""
        caption="vs previous 30 days"
        loading
      />
    </li>
  </ul>
</template>

<style scoped>
.kit-stats {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(10rem, 100%), 1fr));
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.kit-stats > li {
  display: grid;
  min-width: 0;
}
</style>
