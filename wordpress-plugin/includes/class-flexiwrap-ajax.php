<?php
namespace FlexiWrap;

if (!defined('ABSPATH')) { exit; }

final class Ajax {

    public static function init() : void {
        add_action('wp_enqueue_scripts', [__CLASS__, 'enqueue_assets']);
        add_action('wp_ajax_nopriv_flexiwrap_load_more', [__CLASS__, 'load_more']);
        add_action('wp_ajax_flexiwrap_load_more', [__CLASS__, 'load_more']);
    }

    public static function enqueue_assets() : void {
        // Only enqueue on FlexiWrap pages.
        $page = get_query_var('flexiwrap_page');
        if (!$page) { return; }

        wp_enqueue_style(
            'flexiwrap',
            FLEXIWRAP_PLUGIN_URL . 'assets/css/flexiwrap.css',
            [],
            FLEXIWRAP_VERSION
        );

        wp_enqueue_script(
            'flexiwrap',
            FLEXIWRAP_PLUGIN_URL . 'assets/js/flexiwrap.js',
            ['jquery'],
            FLEXIWRAP_VERSION,
            true
        );

        $opts = Data::get_options();
        wp_localize_script('flexiwrap', 'FlexiWrapAjax', [
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'nonce'   => wp_create_nonce('flexiwrap_nonce'),
            'perPage' => (int)$opts['per_page'],
        ]);
    }

    public static function load_more() : void {
        check_ajax_referer('flexiwrap_nonce', 'nonce');

        $context = isset($_POST['context']) ? sanitize_text_field((string)$_POST['context']) : 'all';
        $subdivision = isset($_POST['subdivision']) ? sanitize_text_field((string)$_POST['subdivision']) : '';
        $sort = isset($_POST['sort']) ? sanitize_text_field((string)$_POST['sort']) : '';
        $offset = isset($_POST['offset']) ? (int)$_POST['offset'] : 0;
        $limit = isset($_POST['limit']) ? (int)$_POST['limit'] : 24;

        $listings = Data::load_listings();
        $filtered = Data::filter_and_sort($listings, [
            'context' => $context,
            'subdivision' => $subdivision,
            'sort' => $sort,
        ]);

        $page = Data::paginate($filtered, $offset, $limit);

        ob_start();
        foreach ($page['items'] as $listing) {
            self::render_card($listing);
        }
        $html = ob_get_clean();

        wp_send_json_success([
            'html' => $html,
            'next_offset' => $page['next_offset'],
            'has_more' => $page['has_more'],
            'total' => $page['total'],
        ]);
    }

    public static function render_card(array $listing) : void {
        $url = esc_url(Data::listing_url($listing));

        $price_num = (int)($listing['list_price_num'] ?? 0);
        $price = $price_num > 0 ? '$' . number_format($price_num) : esc_html($listing['list_price'] ?? '');

        $addr = esc_html($listing['shortaddress'] ?? ($listing['address_csz'] ?? ''));
        if ($addr === '') {
            $street = trim((string)($listing['house_nbr'] ?? '') . ' ' . (string)($listing['streetname'] ?? ''));
            $addr = esc_html($street);
        }

        $beds = esc_html($listing['total_br'] ?? '');
        $baths = esc_html($listing['total_bath'] ?? '');
        $sqft = '';
        if (!empty($listing['details']['sqft_heated_primary'])) {
            $sqft = esc_html($listing['details']['sqft_heated_primary']);
        }

        $photo = '';
        if (!empty($listing['photos'][0])) {
            $photo = esc_url($listing['photos'][0]);
        }

        ?>
        <article class="flexiwrap-card">
            <a class="flexiwrap-card__media" href="<?php echo $url; ?>">
                <?php if ($photo) : ?>
                    <img loading="lazy" src="<?php echo $photo; ?>" alt="<?php echo esc_attr($addr); ?>" />
                <?php else : ?>
                    <div class="flexiwrap-card__placeholder"></div>
                <?php endif; ?>
            </a>

            <div class="flexiwrap-card__body">
                <div class="flexiwrap-card__price"><?php echo esc_html($price); ?></div>
                <div class="flexiwrap-card__addr"><a href="<?php echo $url; ?>"><?php echo $addr; ?></a></div>

                <div class="flexiwrap-card__meta">
                    <?php if ($beds !== '') : ?><span><?php echo $beds; ?> bd</span><?php endif; ?>
                    <?php if ($baths !== '') : ?><span><?php echo $baths; ?> ba</span><?php endif; ?>
                    <?php if ($sqft !== '') : ?><span><?php echo $sqft; ?> sqft</span><?php endif; ?>
                </div>
            </div>
        </article>
        <?php
    }
}
