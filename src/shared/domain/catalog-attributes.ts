export type CatalogAttributeType = 'text' | 'number' | 'boolean' | 'list' | 'url'
export type CatalogAttributeValue = string | number | boolean | string[]
export type CatalogAttributeValues = Record<string, CatalogAttributeValue>
