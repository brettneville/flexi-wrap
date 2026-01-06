<?php
namespace FlexiWrap;

if (!defined('ABSPATH')) { exit; }

final class Data {

    public static function get_options() : array {
        $defaults = [
            'json_path' => '',
            'per_page' => 24,
            'aliases_json' => '',
        ];

        $opts = get_option('flexiwrap_options', []);
        if (!is_array($opts)) { $opts = []; }
        $opts = array_merge($defaults, $opts);

        $opts['per_page'] = max(1, (int)$opts['per_page']);

        return $opts;
    }

    public static function get_alias_map() : array {
        $opts = self::get_options();
        $raw = trim((string)$opts['aliases_json']);
        if ($raw === '') { return []; }

        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) { return []; }

        // Normalize: page_slug => [keys...]
        $out = [];
        foreach ($decoded as $page_slug => $values) {
            $page_slug = self::slugify((string)$page_slug);
            if (!$page_slug) { continue; }
            $out[$page_slug] = [];
            if (is_array($values)) {
                foreach ($values as $v) {
                    $k = self::slugify((string)$v);
                    if ($k) { $out[$page_slug][] = $k; }
                }
            }
            $out[$page_slug] = array_values(array_unique($out[$page_slug]));
        }
        return $out;
    }

    public static function load_listings() : array {
        $opts = self::get_options();
        $path = trim((string)$opts['json_path']);
        if ($path === '') { return []; }

        // Allow relative paths (relative to ABSPATH) for convenience.
        if ($path[0] !== '/' && !preg_match('~^[A-Za-z]:\\\\~', $path)) {
            $path = rtrim(ABSPATH, '/\\') . '/' . ltrim($path, '/\\');
        }

        if (!file_exists($path) || !is_readable($path)) { return []; }

        $mtime = (int)@filemtime($path);
        $key = 'flexiwrap_data_' . md5($path) . '_' . $mtime;

        $cached = get_transient($key);
        if (is_array($cached)) {
            return $cached;
        }

        $json = @file_get_contents($path);
        if ($json === false) { return []; }

        $data = json_decode($json, true);
        if (!is_array($data)) { return []; }

        // Normalize each listing for stable rendering/filter/sort.
        $normalized = [];
        foreach ($data as $row) {
            if (!is_array($row)) { continue; }
            $n = self::normalize_listing($row);
            if (!$n) { continue; }
            $normalized[] = $n;
        }

        // Cache briefly. The cache key includes filemtime, so it will rotate automatically.
        set_transient($key, $normalized, 10 * MINUTE_IN_SECONDS);

        return $normalized;
    }

    public static function find_by_mls(string $mls_id) : ?array {
        $mls_id = preg_replace('/[^0-9]/', '', $mls_id);
        if ($mls_id === '') { return null; }

        $listings = self::load_listings();
        foreach ($listings as $l) {
            if (!empty($l['mls_id']) && (string)$l['mls_id'] === $mls_id) {
                return $l;
            }
        }
        return null;
    }

    public static function filter_and_sort(array $listings, array $args) : array {
        $context = isset($args['context']) ? (string)$args['context'] : 'all';
        $subdivision_slug = isset($args['subdivision']) ? self::slugify((string)$args['subdivision']) : '';
        $sort = isset($args['sort']) ? (string)$args['sort'] : '';

        if ($context === 'subdivision' && $subdivision_slug !== '') {
            $alias_map = self::get_alias_map();
            $allowed = [$subdivision_slug];

            if (isset($alias_map[$subdivision_slug]) && is_array($alias_map[$subdivision_slug])) {
                $allowed = array_merge($allowed, $alias_map[$subdivision_slug]);
            }
            $allowed = array_values(array_unique(array_filter($allowed)));

            $listings = array_values(array_filter($listings, function($l) use ($allowed) {
                $k = isset($l['subdivision_key']) ? (string)$l['subdivision_key'] : '';
                return $k !== '' && in_array($k, $allowed, true);
            }));
        }

        if ($sort === 'price_asc') {
            usort($listings, function($a, $b) {
                return (int)($a['list_price_num'] ?? 0) <=> (int)($b['list_price_num'] ?? 0);
            });
        } elseif ($sort === 'price_desc') {
            usort($listings, function($a, $b) {
                return (int)($b['list_price_num'] ?? 0) <=> (int)($a['list_price_num'] ?? 0);
            });
        }

        return $listings;
    }

    public static function paginate(array $listings, int $offset, int $limit) : array {
        $offset = max(0, $offset);
        $limit = max(1, $limit);
        $slice = array_slice($listings, $offset, $limit);
        $has_more = ($offset + $limit) < count($listings);

        return [
            'items' => $slice,
            'next_offset' => $offset + $limit,
            'has_more' => $has_more,
            'total' => count($listings),
        ];
    }

    public static function listing_url(array $listing) : string {
        $mls = isset($listing['mls_id']) ? (string)$listing['mls_id'] : '';
        $slug = isset($listing['address_slug']) ? (string)$listing['address_slug'] : '';
        if ($mls === '') { return home_url('/'); }
        if ($slug === '') { $slug = 'listing'; }
        return home_url('/listing/' . rawurlencode($slug . '-' . $mls) . '/');
    }

    public static function community_url(string $subdivision_slug) : string {
        $subdivision_slug = self::slugify($subdivision_slug);
        if ($subdivision_slug === '') { return home_url('/listings/'); }
        return home_url('/community/' . rawurlencode($subdivision_slug) . '/');
    }

    public static function slugify(string $s) : string {
        $s = strtolower($s);
        $s = html_entity_decode($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $s = preg_replace('/[^a-z0-9\s-]/', '', $s);
        $s = preg_replace('/[\s-]+/', '-', trim($s));
        return trim($s, '-');
    }

    private static function parse_price($price) : int {
        if ($price === null) { return 0; }
        $s = (string)$price;
        $s = preg_replace('/[^0-9]/', '', $s);
        return (int)$s;
    }

    private static function normalize_listing(array $row) : ?array {
        $mls = isset($row['list_nbr']) ? preg_replace('/[^0-9]/', '', (string)$row['list_nbr']) : '';
        if ($mls === '') { return null; }

        $details = isset($row['details']) && is_array($row['details']) ? $row['details'] : [];

        $subdivision = '';
        if (!empty($details['subdivision'])) {
            $subdivision = (string)$details['subdivision'];
        } elseif (!empty($row['subdivision'])) {
            $subdivision = (string)$row['subdivision'];
        } elseif (!empty($row['details_raw']['Subdivision'])) {
            $subdivision = (string)$row['details_raw']['Subdivision'];
        }

        $street = trim(implode(' ', array_filter([
            $row['house_nbr'] ?? '',
            $row['streetdirprefix'] ?? '',
            $row['streetname'] ?? '',
            $row['streetdirsuffix'] ?? '',
            $row['streetsuffix'] ?? '',
        ])));

        $city = (string)($row['city'] ?? ($details['marketing_city'] ?? ''));
        $state = (string)($row['state'] ?? 'NC');
        $zip = (string)($row['zip'] ?? '');

        $address_slug = self::slugify(trim($street . ' ' . $city . ' ' . $state . ' ' . $zip));
        if ($address_slug === '') {
            $address_slug = 'listing';
        }

        $photos = [];
        if (!empty($row['photos']) && is_array($row['photos'])) {
            $photos = $row['photos'];
        }

        // Structured photo objects (future-proof), derived from existing URLs.
        $photo_objects = [];
        foreach ($photos as $u) {
            $u = (string)$u;
            if ($u === '') { continue; }
            // Try to extract cdn + id from sparkplatform URLs.
            if (preg_match('~https?://cdn(?:\d+)?\.photos\.sparkplatform\.com/([^/]+)/([0-9]{20,})-o\.jpg~', $u, $m)) {
                $cdn = $m[1];
                $id = $m[2];
                $photo_objects[] = [
                    'id' => $id,
                    'cdn' => $cdn,
                    'original' => "https://cdn.photos.sparkplatform.com/{$cdn}/{$id}-o.jpg",
                    'resize_template' => "https://cdn.resize.sparkplatform.com/{$cdn}/{w}x{h}/true/{$id}-o.jpg",
                ];
            } else {
                $photo_objects[] = [
                    'id' => '',
                    'cdn' => '',
                    'original' => $u,
                    'resize_template' => '',
                ];
            }
        }

        $out = $row;
        $out['mls_id'] = $mls;
        $out['list_price_num'] = self::parse_price($row['list_price'] ?? '');
        $out['subdivision_name'] = $subdivision;
        $out['subdivision_key'] = self::slugify($subdivision);
        $out['address_slug'] = $address_slug;
        $out['photo_objects'] = $photo_objects;

        return $out;
    }
}
