<?php
use FlexiWrap\Data;
use FlexiWrap\Ajax;

if (!defined('ABSPATH')) { exit; }

get_header();

$opts = Data::get_options();
$per_page = (int)$opts['per_page'];

$subdivision_slug = (string)get_query_var('flexiwrap_subdivision');
$subdivision_slug = Data::slugify($subdivision_slug);

$sort = isset($_GET['sort']) ? sanitize_text_field((string)$_GET['sort']) : '';
$valid_sorts = ['price_asc', 'price_desc'];
if (!in_array($sort, $valid_sorts, true)) { $sort = ''; }

$listings = Data::load_listings();
$filtered = Data::filter_and_sort($listings, [
    'context' => 'subdivision',
    'subdivision' => $subdivision_slug,
    'sort' => $sort,
]);

$page = Data::paginate($filtered, 0, $per_page);
$title = $subdivision_slug ? ucwords(str_replace('-', ' ', $subdivision_slug)) : 'Subdivision';
?>
<main class="flexiwrap-wrap">
    <header class="flexiwrap-header">
        <h1 class="flexiwrap-title"><?php echo esc_html($title); ?></h1>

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

    <section class="flexiwrap-grid" id="flexiwrap-grid"
        data-context="subdivision"
        data-subdivision="<?php echo esc_attr($subdivision_slug); ?>"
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
