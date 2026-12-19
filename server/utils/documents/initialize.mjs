import { createJiti } from 'jiti'
const { closeDbConnection } = createJiti(import.meta.url)('../../db/client.ts')
closeDbConnection()
console.log('Canonical document database initialized')
