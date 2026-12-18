#!/usr/bin/env npx tsx

/**
 * Test script to verify whether updating translation data refreshes a product's updatedAt timestamp.
 *
 * Usage:
 *   npx tsx scripts/test-translation-updated-at.ts <product-id-or-handle> [locale]
 *
 * Examples:
 *   npx tsx scripts/test-translation-updated-at.ts gid://shopify/Product/123456789
 *   npx tsx scripts/test-translation-updated-at.ts my-product-handle fr
 */

import { selectShop, createShopifyClient, ShopifyClient } from '../src/shopify-client';
import chalk from 'chalk';

// GraphQL Queries
const GET_FIRST_PRODUCT = `
  query getFirstProduct {
    products(first: 1, sortKey: UPDATED_AT, reverse: true) {
      edges {
        node {
          id
          title
          handle
          updatedAt
        }
      }
    }
  }
`;

const GET_PRODUCT_UPDATED_AT = `
  query getProductUpdatedAt($id: ID!) {
    product(id: $id) {
      id
      title
      handle
      updatedAt
    }
  }
`;

const GET_PRODUCT_BY_HANDLE = `
  query getProductByHandle($handle: String!) {
    productByHandle(handle: $handle) {
      id
      title
      handle
      updatedAt
    }
  }
`;

const GET_SHOP_LOCALES = `
  query getShopLocales {
    shopLocales {
      locale
      primary
      published
    }
  }
`;

const GET_TRANSLATABLE_RESOURCE = `
  query getTranslatableResource($resourceId: ID!) {
    translatableResource(resourceId: $resourceId) {
      resourceId
      translatableContent {
        key
        value
        digest
        locale
      }
    }
  }
`;

const GET_TRANSLATIONS = `
  query getTranslations($resourceId: ID!, $locale: String!) {
    translatableResource(resourceId: $resourceId) {
      resourceId
      translations(locale: $locale) {
        key
        value
        locale
        outdated
      }
    }
  }
`;

const REGISTER_TRANSLATIONS = `
  mutation translationsRegister($resourceId: ID!, $translations: [TranslationInput!]!) {
    translationsRegister(resourceId: $resourceId, translations: $translations) {
      translations {
        key
        value
        locale
      }
      userErrors {
        field
        message
      }
    }
  }
`;

interface Product {
  id: string;
  title: string;
  handle: string;
  updatedAt: string;
}

interface ShopLocale {
  locale: string;
  primary: boolean;
  published: boolean;
}

interface TranslatableContent {
  key: string;
  value: string | null;
  digest: string;
  locale: string;
}

interface Translation {
  key: string;
  value: string | null;
  locale: string;
  outdated: boolean;
}

async function getFirstProduct(client: ShopifyClient): Promise<Product | null> {
  const response = await client.request<{
    products: { edges: { node: Product }[] };
  }>(GET_FIRST_PRODUCT);
  return response.data.products.edges[0]?.node ?? null;
}

async function getProductById(client: ShopifyClient, id: string): Promise<Product | null> {
  const response = await client.request<{ product: Product | null }>(GET_PRODUCT_UPDATED_AT, {
    variables: { id },
  });
  return response.data.product;
}

async function getProductByHandle(client: ShopifyClient, handle: string): Promise<Product | null> {
  const response = await client.request<{ productByHandle: Product | null }>(GET_PRODUCT_BY_HANDLE, {
    variables: { handle },
  });
  return response.data.productByHandle;
}

async function getShopLocales(client: ShopifyClient): Promise<ShopLocale[]> {
  const response = await client.request<{ shopLocales: ShopLocale[] }>(GET_SHOP_LOCALES);
  return response.data.shopLocales;
}

async function getTranslatableContent(
  client: ShopifyClient,
  resourceId: string
): Promise<TranslatableContent[]> {
  const response = await client.request<{
    translatableResource: { translatableContent: TranslatableContent[] } | null;
  }>(GET_TRANSLATABLE_RESOURCE, {
    variables: { resourceId },
  });
  return response.data.translatableResource?.translatableContent ?? [];
}

async function getTranslations(
  client: ShopifyClient,
  resourceId: string,
  locale: string
): Promise<Translation[]> {
  const response = await client.request<{
    translatableResource: { translations: Translation[] } | null;
  }>(GET_TRANSLATIONS, {
    variables: { resourceId, locale },
  });
  return response.data.translatableResource?.translations ?? [];
}

async function registerTranslation(
  client: ShopifyClient,
  resourceId: string,
  key: string,
  value: string,
  locale: string,
  translatableContentDigest: string
): Promise<boolean> {
  const response = await client.request<{
    translationsRegister: {
      translations: { key: string; value: string; locale: string }[] | null;
      userErrors: { field: string; message: string }[];
    };
  }>(REGISTER_TRANSLATIONS, {
    variables: {
      resourceId,
      translations: [
        {
          key,
          value,
          locale,
          translatableContentDigest,
        },
      ],
    },
  });

  const { userErrors } = response.data.translationsRegister;
  if (userErrors.length > 0) {
    console.error(chalk.red('Translation registration errors:'));
    userErrors.forEach((e) => console.error(`  - ${e.field}: ${e.message}`));
    return false;
  }

  return true;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function showHelp() {
  console.log('Usage: npx tsx scripts/test-translation-updated-at.ts [product-id-or-handle] [locale]');
  console.log();
  console.log('Arguments:');
  console.log('  product-id-or-handle  Product GID or handle to test (optional)');
  console.log('                        If not specified, uses most recently updated product');
  console.log('  locale                Optional locale code (e.g., fr, es, de)');
  console.log('                        If not specified, uses first non-primary locale');
  console.log();
  console.log('Examples:');
  console.log('  npx tsx scripts/test-translation-updated-at.ts');
  console.log('  npx tsx scripts/test-translation-updated-at.ts gid://shopify/Product/123456789');
  console.log('  npx tsx scripts/test-translation-updated-at.ts my-product-handle');
  console.log('  npx tsx scripts/test-translation-updated-at.ts my-product-handle fr');
  console.log();
  console.log('Options:');
  console.log('  -s, --shop <name>  Shop name to use (overrides default)');
  console.log('  -h, --help         Show this help message');
}

async function main() {
  const args = process.argv.slice(2);

  if (args.includes('-h') || args.includes('--help')) {
    showHelp();
    process.exit(0);
  }

  // Filter out -s/--shop arguments for shop selection
  const shopArgIndex = args.findIndex((a) => a === '-s' || a === '--shop');
  let shopOverride: string | undefined;
  const filteredArgs = [...args];

  if (shopArgIndex !== -1 && args[shopArgIndex + 1]) {
    shopOverride = args[shopArgIndex + 1];
    filteredArgs.splice(shopArgIndex, 2);
  }

  const productIdOrHandle = filteredArgs[0]; // May be undefined
  const targetLocale = filteredArgs[1]; // Optional, will use first non-primary locale if not specified

  // Select shop
  const shop = await selectShop(shopOverride);
  const client = createShopifyClient(shop);

  console.log(chalk.bold('\n=== Translation updatedAt Test ===\n'));

  // Step 1: Get the product
  console.log(chalk.blue('Step 1: Fetching product...'));
  let product: Product | null;

  if (!productIdOrHandle) {
    console.log('  No product specified, fetching most recently updated product...');
    product = await getFirstProduct(client);
  } else if (productIdOrHandle.startsWith('gid://')) {
    product = await getProductById(client, productIdOrHandle);
  } else {
    product = await getProductByHandle(client, productIdOrHandle);
  }

  if (!product) {
    const msg = productIdOrHandle
      ? `Product not found: ${productIdOrHandle}`
      : 'No products found in the shop';
    console.error(chalk.red(msg));
    process.exit(1);
  }

  console.log(`  Product: ${chalk.green(product.title)} (${product.handle})`);
  console.log(`  ID: ${product.id}`);
  const initialUpdatedAt = product.updatedAt;
  console.log(`  Initial updatedAt: ${chalk.yellow(initialUpdatedAt)}`);

  // Step 2: Get shop locales
  console.log(chalk.blue('\nStep 2: Fetching shop locales...'));
  const locales = await getShopLocales(client);
  const primaryLocale = locales.find((l) => l.primary);
  const secondaryLocales = locales.filter((l) => !l.primary && l.published);

  console.log(`  Primary locale: ${primaryLocale?.locale}`);
  console.log(`  Secondary locales: ${secondaryLocales.map((l) => l.locale).join(', ') || 'none'}`);

  // Determine which locale to use for translation
  let locale: string;
  if (targetLocale) {
    locale = targetLocale;
  } else if (secondaryLocales.length > 0) {
    locale = secondaryLocales[0].locale;
  } else {
    console.error(chalk.red('\nNo secondary locales found. Please add a secondary locale to your shop.'));
    console.log('You can specify a locale manually: npx tsx scripts/test-translation-updated-at.ts <product> <locale>');
    process.exit(1);
  }

  console.log(`  Using locale for test: ${chalk.cyan(locale)}`);

  // Step 3: Get translatable content (to get the digest)
  console.log(chalk.blue('\nStep 3: Fetching translatable content...'));
  const translatableContent = await getTranslatableContent(client, product.id);

  if (translatableContent.length === 0) {
    console.error(chalk.red('No translatable content found for this product.'));
    process.exit(1);
  }

  // Find the title field
  const titleContent = translatableContent.find((c) => c.key === 'title');
  if (!titleContent) {
    console.error(chalk.red('Could not find "title" in translatable content.'));
    process.exit(1);
  }

  console.log(`  Title digest: ${titleContent.digest}`);
  console.log(`  Original title: "${titleContent.value}"`);

  // Step 4: Get current translations
  console.log(chalk.blue('\nStep 4: Fetching current translations...'));
  const currentTranslations = await getTranslations(client, product.id, locale);
  const currentTitleTranslation = currentTranslations.find((t) => t.key === 'title');

  if (currentTitleTranslation) {
    console.log(`  Current title translation (${locale}): "${currentTitleTranslation.value}"`);
  } else {
    console.log(`  No existing title translation for locale ${locale}`);
  }

  // Step 5: Register a new/updated translation
  console.log(chalk.blue('\nStep 5: Updating translation...'));
  const timestamp = new Date().toISOString();
  const newTranslationValue = currentTitleTranslation?.value
    ? `${currentTitleTranslation.value.replace(/ \[Updated:.*\]$/, '')} [Updated: ${timestamp}]`
    : `${titleContent.value} [${locale}] [Updated: ${timestamp}]`;

  console.log(`  New translation value: "${newTranslationValue}"`);

  const success = await registerTranslation(
    client,
    product.id,
    'title',
    newTranslationValue,
    locale,
    titleContent.digest
  );

  if (!success) {
    console.error(chalk.red('Failed to register translation.'));
    process.exit(1);
  }

  console.log(chalk.green('  Translation registered successfully!'));

  // Step 6: Wait a moment and re-fetch the product
  console.log(chalk.blue('\nStep 6: Waiting 2 seconds before re-fetching product...'));
  await sleep(2000);

  console.log(chalk.blue('\nStep 7: Re-fetching product to check updatedAt...'));
  const updatedProduct = await getProductById(client, product.id);

  if (!updatedProduct) {
    console.error(chalk.red('Failed to re-fetch product.'));
    process.exit(1);
  }

  const finalUpdatedAt = updatedProduct.updatedAt;
  console.log(`  Final updatedAt: ${chalk.yellow(finalUpdatedAt)}`);

  // Step 8: Compare timestamps
  console.log(chalk.bold('\n=== Results ===\n'));
  console.log(`Initial updatedAt: ${initialUpdatedAt}`);
  console.log(`Final updatedAt:   ${finalUpdatedAt}`);

  const initialDate = new Date(initialUpdatedAt);
  const finalDate = new Date(finalUpdatedAt);

  if (finalDate > initialDate) {
    console.log(chalk.green.bold('\n✓ RESULT: updatedAt WAS refreshed when translation was updated!'));
    console.log(`  Time difference: ${(finalDate.getTime() - initialDate.getTime()) / 1000} seconds`);
  } else {
    console.log(chalk.red.bold('\n✗ RESULT: updatedAt was NOT refreshed when translation was updated.'));
    console.log('  The timestamps are identical.');
  }

  console.log();
}

main().catch((error) => {
  console.error(chalk.red('Error:'), error.message);
  process.exit(1);
});
