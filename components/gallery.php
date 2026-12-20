<dialog id="gallery-modal" class="modal" closedby="any" aria-label="Image Gallery">
    <div class="modal-content modal-lg flex-col">
        <div class="flex-row justify-between align-center mb-md">
            <h2>Image Gallery</h2>
            <div>
                <button id="btn-upload-new" class="btn-primary" type="button">Upload New</button>
            </div>
            <input type="file" id="gallery-file-input" class="hidden" accept="image/*">
        </div>
        <div id="gallery-grid-view">
            <div id="gallery-grid" class="gallery-grid">
                <!-- Images injected here -->
            </div>
            <div id="gallery-pagination" class="flex-center gap-sm mt-md">
                <!-- Will be rendered by Pagination component -->
                <button id="btn-gal-prev" class="btn-secondary" type="button">Prev</button>
                <span id="gal-page-info">Page 1 of 1</span>
                <button id="btn-gal-next" class="btn-secondary" type="button">Next</button>
            </div>
            <div class="text-right mt-md">
                <button id="btn-close-gallery" class="btn-secondary" type="button">Close</button>
            </div>
        </div>
    </div>
</dialog>
