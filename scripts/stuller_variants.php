<?php
/**
 * Stuller metal-variant export.
 *
 * For every SKU in the config's filters['SKU'] list, finds the same style in the other
 * metals (14K white / yellow / rose gold, platinum) and writes ONE CSV ROW PER METAL
 * VARIANT, including every image URL, to <output_dir>/variants.csv.
 * Rows of the same style share the BaseSku value, so a storefront can group them and
 * swap the image set when a shopper picks a metal.
 *
 * Usage: php stuller_variants.php /path/to/config-xxx.php
 * The config is the same kind stuller_sync.php uses (username, password, filters.SKU, output_dir).
 */

if (PHP_SAPI !== 'cli') {
    exit;
}

const METALS = ['14KW', '14KY', '14KR', '18KW', '18KY', '18KR', 'PLAT'];
const COLUMNS = [
    'BaseSku', 'Series', 'Metal', 'IsBase', 'SKU', 'Id', 'Description', 'ShortDescription',
    'Status', 'Orderable', 'OnHand', 'Price', 'DiscountPercent', 'SalePrice', 'Currency', 'GramWeight',
    'MerchandisingCategory1', 'MerchandisingCategory2', 'MerchandisingCategory3', 'ImageUrls',
    'SizePrices', 'GroupDescription',
];
// Band sizes the shop sells. For every metal except 18K and platinum (priced from 14K in the shop) the
// configureproduct endpoint is asked for the total price at each of these sizes; the answers go into the
// SizePrices column as "5=815.99|5.5=815.99|6=846.99|...".
const SIZES = ['5', '5.5', '6', '6.5', '7', '7.5', '8', '8.5', '9', '9.5', '10'];
const SIZE_CACHE_SECONDS = 86400;

set_time_limit(0);
umask(0077);

$cfgFile = $argv[1] ?? '';
if (!is_readable($cfgFile)) {
    fwrite(STDERR, "Usage: php stuller_variants.php config-file.php\n");
    exit(1);
}
$cfg = require $cfgFile;
$skus = array_values(array_unique($cfg['filters']['SKU'] ?? []));
if (!$skus) {
    fwrite(STDERR, "No filters.SKU list in the config.\n");
    exit(1);
}
$dir = rtrim($cfg['output_dir'], '/');
if (!is_dir($dir) && !mkdir($dir, 0700, true)) {
    fwrite(STDERR, "Cannot create $dir\n");
    exit(1);
}

$ch = curl_init('https://api.stuller.com/v2/products');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_USERPWD => $cfg['username'] . ':' . $cfg['password'],
    CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Accept: application/json'],
    CURLOPT_ENCODING => '',
    CURLOPT_CONNECTTIMEOUT => 20,
    CURLOPT_TIMEOUT => 120,
]);

function post($ch, array $body, $path = 'products')
{
    for ($i = 1; $i <= 4; $i++) {
        curl_setopt($ch, CURLOPT_URL, 'https://api.stuller.com/v2/' . $path);
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
        $raw = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if ($raw !== false && $code === 200) {
            $d = json_decode($raw, true);
            if (is_array($d)) {
                return $d;
            }
        }
        if ($raw !== false && $code !== 429 && $code < 500) {
            throw new RuntimeException("HTTP $code " . substr($raw, 0, 200));
        }
        if ($i === 4) {
            throw new RuntimeException("Stuller API failed after 4 attempts (HTTP $code)");
        }
        sleep(5 * $i);
    }
}

/** Returns every product of a request, following NextPage. */
function pull($ch, array $body)
{
    $all = [];
    $next = null;
    for ($page = 0; $page < 200; $page++) {
        $b = $body + ['PageSize' => 500];
        if ($next) {
            $b['NextPage'] = $next;
        }
        $d = post($ch, $b);
        foreach ($d['Products'] ?? [] as $p) {
            $all[] = $p;
        }
        $next = $d['NextPage'] ?? null;
        if (!$next) {
            break;
        }
        usleep(250000);
    }
    return $all;
}

function el($p, $name)
{
    foreach ($p['DescriptiveElementGroup']['DescriptiveElements'] ?? [] as $e) {
        if (($e['Name'] ?? '') === $name) {
            return $e['DisplayValue'] ?? $e['Value'] ?? '';
        }
    }
    return '';
}

/** Description with the leading metal removed: identical for the same style in every metal. */
function styleKey($p)
{
    $d = trim(preg_replace('/\s+/', ' ', $p['Description'] ?? ''));
    return strtolower(preg_replace('/^(10K|14K|18K)\s+(White|Yellow|Rose)\s+Gold\s+|^Platinum\s+/i', '', $d));
}

function imageUrls($p)
{
    $imgs = $p['Images'] ?? [];
    usort($imgs, function ($a, $b) {
        return ($a['SortOrder'] ?? 0) <=> ($b['SortOrder'] ?? 0);
    });
    $urls = [];
    foreach ($imgs as $i) {
        $u = $i['FullUrl'] ?? $i['ZoomUrl'] ?? '';
        if ($u !== '') {
            $urls[] = $u;
        }
    }
    return implode(' | ', $urls);
}

/**
 * Stuller's total price of one SKU at each band size ("5=815.99|6=846.99|..."), from configureproduct.
 * Kept in $cache for 24 hours as long as the SKU's catalog price is unchanged, so the hourly run does not
 * repeat ~11 calls per SKU. A size Stuller refuses is left out (the shop then uses the SKU's plain Price).
 */
function sizePrices($ch, $p, array &$cache)
{
    $sku = $p['SKU'];
    $base = (string) ($p['Price']['Value'] ?? '');
    $hit = $cache[$sku] ?? null;
    if ($hit && ($hit['base'] ?? null) === $base && time() - ($hit['at'] ?? 0) < SIZE_CACHE_SECONDS) {
        return $hit['sizes'];
    }
    $out = [];
    foreach (SIZES as $s) {
        try {
            $d = post($ch, ['ProductId' => $p['Id'], 'Quantity' => 1, 'RingSize' => (float) $s], 'products/configureproduct');
        } catch (Throwable $e) {
            continue;
        }
        $t = $d['TotalPrice']['Value'] ?? null;
        if (is_numeric($t)) {
            $out[] = $s . '=' . number_format((float) $t, 2, '.', '');
        }
        usleep(150000);
    }
    $sizes = implode('|', $out);
    if ($sizes !== '') {
        $cache[$sku] = ['base' => $base, 'at' => time(), 'sizes' => $sizes];
    }
    return $sizes;
}

/**
 * Stuller's API has no discounted-price field: Price is always the list price and DiscountPercent says how much
 * the Stuller web site takes off ("While supplies last" deals). SalePrice is what the web site shows
 * (Price x (100 - DiscountPercent) / 100), or the plain Price when the SKU is not on a deal.
 */
function salePrice($p)
{
    $price = $p['Price']['Value'] ?? null;
    if (!is_numeric($price)) {
        return '';
    }
    $d = (float) ($p['DiscountPercent'] ?? 0);
    $sale = ($d > 0 && $d < 100) ? round((float) $price * (100 - $d)) / 100 : (float) $price;
    return number_format($sale, 2, '.', '');
}

function toRow($p, $baseSku, $series, $sizePrices = '')
{
    $v = function ($x) {
        return is_scalar($x) ? $x : '';
    };
    return [
        $baseSku, $series, el($p, 'Quality'), ($p['SKU'] === $baseSku ? 1 : 0), $p['SKU'], $v($p['Id'] ?? ''),
        trim($p['Description'] ?? ''), $v($p['ShortDescription'] ?? ''), $v($p['Status'] ?? ''),
        empty($p['Orderable']) ? 0 : 1, $v($p['OnHand'] ?? ''), $v($p['Price']['Value'] ?? ''),
        (float) ($p['DiscountPercent'] ?? 0), salePrice($p),
        $v($p['Price']['CurrencyCode'] ?? ''), $v($p['GramWeight'] ?? ''),
        $v($p['MerchandisingCategory1'] ?? ''), $v($p['MerchandisingCategory2'] ?? ''),
        $v($p['MerchandisingCategory3'] ?? ''), imageUrls($p), $sizePrices, $v($p['GroupDescription'] ?? ''),
    ];
}

$tmp = "$dir/products.csv.tmp";
try {
    $bySku = [];
    foreach (pull($ch, ['Include' => ['All'], 'SKU' => $skus]) as $p) {
        $bySku[$p['SKU']] = $p;
    }

    $out = fopen($tmp, 'w');
    fputcsv($out, COLUMNS, ',', '"', '');

    $metalFilter = ['Type' => 'MetalQuality', 'Values' => array_map(function ($m) {
        return ['Value' => $m];
    }, METALS)];
    $seriesCache = [];
    $rows = 0;
    $cacheFile = "$dir/sizeprices-cache.json";
    $sizeCache = is_readable($cacheFile) ? (json_decode((string) file_get_contents($cacheFile), true) ?: []) : [];

    foreach ($skus as $sku) {
        $base = $bySku[$sku] ?? null;
        if (!$base) {
            echo "MISSING $sku\n";
            continue;
        }
        $series = (string) el($base, 'Series');
        $key = styleKey($base);
        $variants = [$base['SKU'] => $base];
        if ($series !== '') {
            if (!isset($seriesCache[$series])) {
                $seriesCache[$series] = pull($ch, [
                    'Include' => ['All'], 'Series' => [$series], 'AdvancedProductFilters' => [$metalFilter],
                ]);
            }
            foreach ($seriesCache[$series] as $p) {
                if (styleKey($p) === $key) {
                    $variants[$p['SKU']] = $p;
                }
            }
        }
        $metals = [];
        foreach ($variants as $p) {
            $quality = el($p, 'Quality');
            // 18K and platinum are priced from the 14K price in the shop, so only the other metals need sizes.
            $sizes = preg_match('/^(18K|Platinum)/i', $quality) ? '' : sizePrices($ch, $p, $sizeCache);
            fputcsv($out, toRow($p, $base['SKU'], $series, $sizes), ',', '"', '');
            $metals[] = preg_replace('/^(\d+K)\s+(\w)\w*\s+Gold$/', '$1$2', $quality);
            $rows++;
        }
        file_put_contents($cacheFile, json_encode($sizeCache), LOCK_EX);
        echo $sku . ' s' . $series . ' n=' . count($variants) . ' ' . implode(',', $metals) . "\n";
    }

    if (!$rows) {
        throw new RuntimeException('No rows written; keeping the previous CSV.');
    }
    fclose($out);
    rename($tmp, "$dir/products.csv");
    echo "DONE $rows rows -> $dir/products.csv\n";
} catch (Throwable $e) {
    if (is_file($tmp)) {
        unlink($tmp);
    }
    fwrite(STDERR, 'ERROR ' . $e->getMessage() . "\n");
    exit(1);
}
