(function($){
  function initLoadMore() {
    var $grid = $('#flexiwrap-grid');
    var $btn = $('#flexiwrap-loadmore');
    if (!$grid.length || !$btn.length) return;

    function setLoading(isLoading) {
      $btn.prop('disabled', isLoading);
      $btn.text(isLoading ? 'Loading…' : 'Load more');
    }

    function maybeHide(hasMore) {
      if (!hasMore) {
        $btn.closest('.flexiwrap-actions').remove();
      }
    }

    $btn.on('click', function(){
      var offset = parseInt($grid.attr('data-offset'), 10) || 0;
      var limit = parseInt($grid.attr('data-limit'), 10) || (window.FlexiWrapAjax ? FlexiWrapAjax.perPage : 24);

      setLoading(true);

      $.post(FlexiWrapAjax.ajaxUrl, {
        action: 'flexiwrap_load_more',
        nonce: FlexiWrapAjax.nonce,
        context: $grid.attr('data-context') || 'all',
        subdivision: $grid.attr('data-subdivision') || '',
        sort: $grid.attr('data-sort') || '',
        offset: offset,
        limit: limit
      }).done(function(resp){
        if (!resp || !resp.success) return;
        if (resp.data && resp.data.html) {
          $grid.append(resp.data.html);
        }
        if (resp.data && typeof resp.data.next_offset !== 'undefined') {
          $grid.attr('data-offset', resp.data.next_offset);
        }
        maybeHide(resp.data && resp.data.has_more);
      }).always(function(){
        setLoading(false);
      });
    });
  }

  $(document).ready(function(){
    initLoadMore();
  });
})(jQuery);
