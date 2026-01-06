<?php
/**
 * Plugin Name: FlexiWrap
 * Description: Flexmls share-link scraper output renderer for WordPress. Serves Listings, Subdivision, and Listing Detail pages from FlexiWrap JSON.
 * Version: 0.2.0
 * Author: Neville Realty Group
 * License: GPLv2 or later
 */

if (!defined('ABSPATH')) { exit; }

define('FLEXIWRAP_VERSION', '0.2.0');
define('FLEXIWRAP_PLUGIN_FILE', __FILE__);
define('FLEXIWRAP_PLUGIN_DIR', plugin_dir_path(__FILE__));
define('FLEXIWRAP_PLUGIN_URL', plugin_dir_url(__FILE__));

require_once FLEXIWRAP_PLUGIN_DIR . 'includes/class-flexiwrap-data.php';
require_once FLEXIWRAP_PLUGIN_DIR . 'includes/class-flexiwrap-router.php';
require_once FLEXIWRAP_PLUGIN_DIR . 'includes/class-flexiwrap-ajax.php';
require_once FLEXIWRAP_PLUGIN_DIR . 'includes/class-flexiwrap-admin.php';

function flexiwrap_boot() : void {
    \FlexiWrap\Router::init();
    \FlexiWrap\Ajax::init();
    if (is_admin()) {
        \FlexiWrap\Admin::init();
    }
}
add_action('plugins_loaded', 'flexiwrap_boot');

register_activation_hook(__FILE__, function() {
    \FlexiWrap\Router::add_rewrite_rules();
    flush_rewrite_rules();
});

register_deactivation_hook(__FILE__, function() {
    flush_rewrite_rules();
});
