<?php
namespace FlexiWrap;

if (!defined('ABSPATH')) { exit; }

final class Router {

    public static function init() : void {
        add_action('init', [__CLASS__, 'add_rewrite_rules']);
        add_filter('query_vars', [__CLASS__, 'register_query_vars']);
        add_filter('template_include', [__CLASS__, 'template_include'], 99);
    }

    public static function add_rewrite_rules() : void {
        // /listings/
        add_rewrite_rule('^listings/?$', 'index.php?flexiwrap_page=listings', 'top');

        // /community/{slug}/
        add_rewrite_rule('^community/([^/]+)/?$', 'index.php?flexiwrap_page=community&flexiwrap_subdivision=$matches[1]', 'top');

        // /listing/{slug}-{mlsid}/  (slug is decorative; MLSID is authoritative)
        add_rewrite_rule('^listing/([^/]+)-([0-9]+)/?$', 'index.php?flexiwrap_page=listing&flexiwrap_mls=$matches[2]&flexiwrap_slug=$matches[1]', 'top');
        // Also accept /listing/{mlsid}/
        add_rewrite_rule('^listing/([0-9]+)/?$', 'index.php?flexiwrap_page=listing&flexiwrap_mls=$matches[1]', 'top');
    }

    public static function register_query_vars(array $vars) : array {
        $vars[] = 'flexiwrap_page';
        $vars[] = 'flexiwrap_subdivision';
        $vars[] = 'flexiwrap_mls';
        $vars[] = 'flexiwrap_slug';
        return $vars;
    }

    public static function template_include(string $template) : string {
        $page = get_query_var('flexiwrap_page');
        if (!$page) { return $template; }

        $page = (string)$page;

        if ($page === 'listings') {
            return FLEXIWRAP_PLUGIN_DIR . 'templates/listings.php';
        }

        if ($page === 'community') {
            return FLEXIWRAP_PLUGIN_DIR . 'templates/community.php';
        }

        if ($page === 'listing') {
            return FLEXIWRAP_PLUGIN_DIR . 'templates/listing-single.php';
        }

        return $template;
    }
}
