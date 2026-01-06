<?php
use FlexiWrap\Data;

if (!defined('ABSPATH')) { exit; }

$mls = (string)get_query_var('flexiwrap_mls');
$listing = Data::find_by_mls($mls);

if (!$listing) {
    status_header(404);
    nocache_headers();
    get_header();
    echo '<main class="flexiwrap-wrap"><h1>Listing Not Found</h1><p>The listing could not be found.</p></main>';
    get_footer();
    exit;
}

// Canonical redirect if slug doesn't match.
$requested_slug = (string)get_query_var('flexiwrap_slug');
$requested_slug = Data::slugify($requested_slug);
$canonical_slug = (string)($listing['address_slug'] ?? '');
$canonical_slug = Data::slugify($canonical_slug);

if ($canonical_slug && $requested_slug && $canonical_slug !== $requested_slug) {
    wp_safe_redirect(Data::listing_url($listing), 301);
    exit;
}

get_header();

$price_num = (int)($listing['list_price_num'] ?? 0);
$price = $price_num > 0 ? '$' . number_format($price_num) : esc_html($listing['list_price'] ?? '');

$addr = esc_html($listing['shortaddress'] ?? '');
// Details
$details = isset($listing['details']) && is_array($listing['details']) ? $listing['details'] : [];
$subdivision = esc_html($details['subdivision'] ?? ($listing['subdivision_name'] ?? ''));
$city = esc_html($listing['city'] ?? ($details['marketing_city'] ?? ''));
$zip = esc_html($listing['zip'] ?? '');
$beds = esc_html($listing['total_br'] ?? '');
$baths = esc_html($listing['total_bath'] ?? '');
$sqft = esc_html($details['sqft_heated_primary'] ?? '');

$photos = (isset($listing['photos']) && is_array($listing['photos'])) ? $listing['photos'] : [];
?>
<main class="flexiwrap-wrap flexiwrap-single">
    <header class="flexiwrap-single__header">
        <h1 class="flexiwrap-single__title"><?php echo $addr ? $addr : 'Listing ' . esc_html($listing['mls_id']); ?></h1>
        <div class="flexiwrap-single__price"><?php echo esc_html($price); ?></div>
        <div class="flexiwrap-single__meta">
            <?php if ($beds !== '') : ?><span><?php echo $beds; ?> bd</span><?php endif; ?>
            <?php if ($baths !== '') : ?><span><?php echo $baths; ?> ba</span><?php endif; ?>
            <?php if ($sqft !== '') : ?><span><?php echo $sqft; ?> sqft</span><?php endif; ?>
            <?php if ($subdivision !== '') : ?><span><?php echo $subdivision; ?></span><?php endif; ?>
            <?php if ($city !== '') : ?><span><?php echo $city; ?></span><?php endif; ?>
            <?php if ($zip !== '') : ?><span><?php echo $zip; ?></span><?php endif; ?>
        </div>
    </header>

    <?php if (!empty($photos)) : ?>
        <section class="flexiwrap-gallery">
            <?php foreach ($photos as $u) : ?>
                <a class="flexiwrap-gallery__item" href="<?php echo esc_url($u); ?>" target="_blank" rel="noopener">
                    <img loading="lazy" src="<?php echo esc_url($u); ?>" alt="" />
                </a>
            <?php endforeach; ?>
        </section>
    <?php endif; ?>

    <section class="flexiwrap-single__content">
        <?php if (!empty($details)) : ?>
            <h2>Details</h2>
            <dl class="flexiwrap-dl">
                <?php foreach ($details as $k => $v) : 
                    if ($v === '' || $v === null) { continue; }
                    $label = ucwords(str_replace('_',' ', (string)$k));
                ?>
                    <div class="flexiwrap-dl__row">
                        <dt><?php echo esc_html($label); ?></dt>
                        <dd><?php echo esc_html((string)$v); ?></dd>
                    </div>
                <?php endforeach; ?>
            </dl>
        <?php endif; ?>

        <?php if (!empty($listing['details_raw']) && is_array($listing['details_raw'])) : ?>
            <details class="flexiwrap-raw">
                <summary>Raw Fields</summary>
                <pre><?php echo esc_html(json_encode($listing['details_raw'], JSON_PRETTY_PRINT)); ?></pre>
            </details>
        <?php endif; ?>
    </section>
</main>
<?php
get_footer();
