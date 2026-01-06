<?php
use FlexiWrap\Data;
use FlexiWrap\Ajax;

if (!defined('ABSPATH')) { exit; }

get_header();

$opts = Data::get_options();
$per_page = (int)$opts['per_page'];

$sort = isset($_GET['sort']) ? sanitize_text_field((string)$_GET['sort']) : '';
$valid_sorts = ['price_asc', 'price_desc'];
if (!in_array($sort, $valid_sorts, true)) { $sort = ''; }

$listings = Data::load_listings();
$filtered = Data::filter_and_sort($listings, [
    'context' => 'all',
    'sort' => $sort,
]);

$page = Data::paginate($filtered, 0, $per_page);
?>
<main class="flexiwrap-wrap">
    <header class="flexiwrap-header">
        <h1 class="flexiwrap-title">Listings</h1>

        <div class="flexiwrap-controls">
            <form method="get" class="flexiwrap-sort">
                <label>
                    Sort:
                    <select name="sort" onchange="this.form.submit()">
                        <option value="" <?php selected($sort, ''); ?>>Default</option>
                        <option value="price_asc" <?php selected($sort, 'price_asc'); ?>>Price: Low to High</option>
                        <option value="price_desc" <?php selected($sort, 'price_desc'); ?>>Price: High to Low</option>
                    </select>
                </label>
            </form>
        </div>
    </header>

    <?php if (empty($listings)) : ?>
        <div class="flexiwrap-notice">
            <p>No data found. In WordPress Admin, go to <em>Settings → FlexiWrap</em> and set the JSON file path.</p>
        </div>
    <?php endif; ?>

    <section class="flexiwrap-grid" id="flexiwrap-grid"
        data-context="all"
        data-subdivision=""
        data-sort="<?php echo esc_attr($sort); ?>"
        data-offset="<?php echo esc_attr((string)$page['next_offset']); ?>"
        data-limit="<?php echo esc_attr((string)$per_page); ?>"
        data-has-more="<?php echo $page['has_more'] ? '1' : '0'; ?>"
    >
        <?php foreach ($page['items'] as $listing) { Ajax::render_card($listing); } ?>
    </section>

    <?php if ($page['has_more']) : ?>
        <div class="flexiwrap-actions">
            <button class="flexiwrap-loadmore" id="flexiwrap-loadmore" type="button">Load more</button>
        </div>
    <?php endif; ?>
</main>
<?php
get_footer();
