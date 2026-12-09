# Catalog data model

The sample module: a product catalog with brands, categories and products. Field names are the shared ones in `docs/field-names.md` of tl-framework. The code keeps `CreatedAtUtc` and `UpdatedAtUtc` for the shared `CreatedOnUtc` and `LastModifiedOnUtc`. Every record belongs to one tenant.

## Entities

### Brand

A maker of products, shown with its description and logo.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `Name` | text | What the brand is called | yes |
| `Slug` | text | The brand's name in a web address | yes |
| `Description` | text | A short line about the brand | no |
| `LogoUrl` | text | Link to the logo image | no |
| `CreatedOnUtc`, `LastModifiedOnUtc` | date and time | When the brand was added and last changed | yes, no |
| `IsDeleted`, `DeletedOnUtc`, `DeletedBy` | yes/no, date and time, link | Soft delete: whether, when and by whom | yes, no, no |

### Category

A group of products. A category may sit under a parent category.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `Name` | text | What the category is called | yes |
| `Slug` | text | The category's name in a web address | yes |
| `Description` | text | A short line about the category | no |
| `ParentCategoryId` | link | The category it sits under; empty for a top-level one | no |
| `CreatedOnUtc`, `LastModifiedOnUtc` | date and time | When the category was added and last changed | yes, no |
| `IsDeleted`, `DeletedOnUtc`, `DeletedBy` | yes/no, date and time, link | Soft delete | yes, no, no |

### Product

Something the tenant sells.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `Sku` | text | The stock-keeping code, one per product | yes |
| `Name` | text | What the product is called | yes |
| `Slug` | text | The product's name in a web address | yes |
| `Description` | text | A longer text about the product | no |
| `BrandId` | link | The brand that makes it | yes |
| `CategoryId` | link | The category it belongs to | yes |
| `Price` | money | The price: `Amount` and `CurrencyCode` together | yes |
| `Stock` | number | How many are in stock | yes |
| `IsActive` | yes/no | Whether the product is offered for sale | yes |
| `CreatedOnUtc`, `LastModifiedOnUtc` | date and time | When the product was added and last changed | yes, no |
| `IsDeleted`, `DeletedOnUtc`, `DeletedBy` | yes/no, date and time, link | Soft delete | yes, no, no |

### ProductImage

A picture of a product. Deleting the product removes its pictures.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `ProductId` | link | The product it shows | yes |
| `FileAssetId` | link | The uploaded file, when the picture was uploaded | no |
| `Url` | text | Link to the picture | yes |
| `IsThumbnail` | yes/no | Whether it is the small picture in lists | yes |
| `SortOrder` | number | Its place among the product's pictures | yes |
| `CreatedOnUtc` | date and time | When the picture was added | yes |

## Demo data

`CatalogSeedData` seeds each demo tenant with:

- 4 brands: Acme Goods, Northwind, Contoso Studio, Fabrikam.
- 4 top-level categories (Apparel, Home & Living, Outdoor, Tools) and 7 child categories (Tops, Outerwear, Furniture, Lighting, Camping, Hand Tools, Power Tools).
- 10 products in USD, from a 24.00 tee to a 489.00 lounge chair, each with a SKU such as `ACM-TS-001`, a brand, a category and a stock count.
